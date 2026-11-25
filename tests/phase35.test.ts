import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { ServerResponse } from "node:http";
import { createMutationLimiter } from "../server/admin/rateLimit";
import {
  readBoundedDownload,
  MAX_DOWNLOAD_BYTES,
} from "../server/admin/boundedDownload";
import { createGlyphWriteHandler } from "../server/admin/glyphHttp";
import { createGlyphBatchHandler } from "../server/admin/glyphBatch";
import {
  createSession,
  hashAdminPassword,
  readAdminConfig,
  requireAdmin,
  type AdminConfig,
} from "../server/admin/auth";
import type { ApiRequest } from "../server/admin/request";
import {
  scanCloudGlyphs,
  listCloudGlyphs,
  buildGlyphIndex,
} from "../server/glyphStorage";
import { validateManifest } from "../src/services/cloudGlyphLibrary";
let config: AdminConfig;
beforeAll(async () => {
  config = readAdminConfig({
    ADMIN_PASSWORD_HASH: await hashAdminPassword("audit-password"),
    ADMIN_SESSION_SECRET: "x".repeat(43),
    ADMIN_ALLOWED_ORIGIN: "https://example.com",
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
describe("mutation rate limits", () => {
  it("limits a session, isolates other sessions, and expires the window", () => {
    let now = 0;
    const limit = createMutationLimiter(() => now, 2);
    limit("one");
    limit("one");
    expect(() => limit("one")).toThrow("頻繁");
    expect(() => limit("two")).not.toThrow();
    now = 60000;
    expect(() => limit("one")).not.toThrow();
  });
  it("bounds memory when many distinct sessions are received", () => {
    const limit = createMutationLimiter(() => 0);
    for (let i = 0; i < 1000; i++) limit(String(i));
    expect(() => limit("overflow")).toThrow("頻繁");
    expect(() => limit("0")).not.toThrow();
  });
});
describe("bounded administrative download", () => {
  it("preserves exact bytes and transparency data", async () => {
    async function* stream() {
      yield new Uint8Array([0, 1]);
      yield new Uint8Array([2, 0]);
    }
    expect(await readBoundedDownload(stream())).toEqual(
      Buffer.from([0, 1, 2, 0]),
    );
  });
  it("stops a stream with missing or misleading Content-Length", async () => {
    let closed = false,
      third = false;
    async function* stream() {
      try {
        yield Buffer.alloc(MAX_DOWNLOAD_BYTES);
        yield Buffer.alloc(1);
        third = true;
        yield Buffer.alloc(1);
      } finally {
        closed = true;
      }
    }
    await expect(readBoundedDownload(stream())).rejects.toMatchObject({
      status: 413,
    });
    expect(closed).toBe(true);
    expect(third).toBe(false);
  });
  it("rejects an empty download", async () => {
    const stream: AsyncIterable<Uint8Array> = {
      async *[Symbol.asyncIterator]() {
        yield new Uint8Array();
      },
    };
    await expect(readBoundedDownload(stream)).rejects.toMatchObject({
      code: "INVALID_DOWNLOAD",
    });
  });
});
describe("all glyph mutation handlers enforce real session/Origin/CSRF", () => {
  it.each(["upload", "delete", "reindex", "batch"] as const)(
    "rejects unauthorized %s before touching storage",
    async (action) => {
      const writer = vi.fn();
      const deps = {
        authorize: (req: ApiRequest, mutation: boolean) =>
          requireAdmin(req, config, mutation),
        writer,
      };
      const handler =
        action === "batch"
          ? createGlyphBatchHandler(deps)
          : createGlyphWriteHandler(action, deps);
      const { session, token } = createSession(config);
      for (const headers of [
        {},
        {
          cookie: `${config.cookieName}=tampered`,
          origin: config.origin,
          "x-csrf-token": session.csrf,
        },
        { cookie: `${config.cookieName}=${token}`, origin: config.origin },
        {
          cookie: `${config.cookieName}=${token}`,
          origin: "https://evil.example",
          "x-csrf-token": session.csrf,
        },
      ]) {
        let status = 0,
          body = "";
        const res = {
          setHeader: vi.fn(),
          set statusCode(value: number) {
            status = value;
          },
          end: (value: string) => {
            body = value;
          },
        } as unknown as ServerResponse;
        await handler(
          {
            method: action === "delete" ? "DELETE" : "POST",
            headers,
            body: {},
          } as ApiRequest,
          res,
        );
        expect([401, 403]).toContain(status);
        expect(body).not.toContain(config.secret);
        expect(writer).not.toHaveBeenCalled();
      }
    },
  );
});
it("searches and paginates 3,000 cloud characters across S3 listing pages without loading PNGs", async () => {
  let calls = 0;
  const snapshot = await scanCloudGlyphs(
    {
      list: async (token) => {
        const start = token ? Number(token) : 0;
        calls++;
        return {
          $metadata: {},
          Contents: Array.from({ length: 1000 }, (_, i) => ({
            Key: `${(0x4e00 + start + i).toString(16).toUpperCase()}.png`,
            Size: 100,
            ETag: '"version"',
          })),
          IsTruncated: start < 2000,
          NextContinuationToken:
            start < 2000 ? String(start + 1000) : undefined,
        };
      },
    },
    "https://glyphs.example.com",
  );
  expect(calls).toBe(3);
  expect(snapshot.glyphs).toHaveLength(3000);
  for (const pageSize of [30, 40, 50]) {
    const names = new Set<string>();
    for (let page = 1; page <= Math.ceil(3000 / pageSize); page++) {
      const response = listCloudGlyphs(
        snapshot,
        new URLSearchParams({ page: String(page), pageSize: String(pageSize) }),
      );
      expect(response.items.length).toBeLessThanOrEqual(pageSize);
      response.items.forEach((g) => names.add(g.key));
    }
    expect(names.size).toBe(3000);
  }
  for (const q of ["愛", "611B", "611B.png"]) {
    const result = listCloudGlyphs(snapshot, new URLSearchParams({ q }));
    // 愛 lies outside the generated range; exact supported searches still return consistent empties.
    expect(result.total).toBe(0);
  }
  const first = snapshot.glyphs[100]!;
  for (const q of [first.character, first.unicode, first.filename])
    expect(listCloudGlyphs(snapshot, new URLSearchParams({ q })).total).toBe(1);
  expect(validateManifest(buildGlyphIndex(snapshot)).totalCharacters).toBe(
    3000,
  );
  expect(
    Buffer.byteLength(JSON.stringify(buildGlyphIndex(snapshot))),
  ).toBeLessThan(4_000_000);
});

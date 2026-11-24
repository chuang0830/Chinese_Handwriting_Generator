import { afterEach, describe, expect, it, vi } from "vitest";
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  S3Client,
  ListObjectsV2Command,
  type ListObjectsV2CommandOutput,
} from "@aws-sdk/client-s3";
import { readFileSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import {
  readR2Config,
  createR2Reader,
  checkR2Connection,
  type R2Reader,
} from "../server/r2";
import { CloudStorageError, storageFailure } from "../server/errors";
import {
  parseCloudGlyphKey,
  publicGlyphUrl,
  scanCloudGlyphs,
  createGlyphRepository,
  listCloudGlyphs,
  buildGlyphIndex,
} from "../server/glyphStorage";
import { createGlyphHandler, type ApiDependencies } from "../server/http";
import type { CloudGlyph, GlyphSnapshot } from "../shared/cloudGlyph";
const account = "a".repeat(32);
const env = {
  R2_ACCOUNT_ID: account,
  R2_ACCESS_KEY_ID: "private-access",
  R2_SECRET_ACCESS_KEY: "private-secret",
  R2_BUCKET_NAME: "private-bucket",
  R2_ENDPOINT: `https://${account}.r2.cloudflarestorage.com`,
  R2_PUBLIC_URL: "https://glyphs.example.com/",
};
const output = (
  value: Partial<ListObjectsV2CommandOutput>,
): ListObjectsV2CommandOutput => ({ $metadata: {}, ...value });
function reader(...pages: ListObjectsV2CommandOutput[]): R2Reader {
  return { list: vi.fn(async () => pages.shift() ?? output({})) };
}
function glyph(key: string): CloudGlyph {
  const parsed = parseCloudGlyphKey(key)!;
  return {
    ...parsed,
    url: publicGlyphUrl("https://glyphs.example.com", key),
    size: 20,
    lastModified: null,
    etag: null,
  };
}
const snapshot = (glyphs: CloudGlyph[]): GlyphSnapshot => ({
  glyphs,
  generatedAt: "2026-11-24T00:00:00.000Z",
  ignoredObjects: 0,
});
afterEach(() => vi.restoreAllMocks());
describe("server-only R2 configuration", () => {
  it("validates all six variables without printing credentials", () => {
    const config = readR2Config(env);
    expect(config.publicUrl).toBe("https://glyphs.example.com");
    expect(config.endpoint).toBe(env.R2_ENDPOINT);
    for (const key of Object.keys(env)) {
      expect(() => readR2Config({ ...env, [key]: "" })).toThrow(key);
    }
  });
  it.each([
    "http://bad.example",
    "https://other.example",
    "https://" + account + ".r2.cloudflarestorage.com/bucket",
    "https://" + account + ".r2.cloudflarestorage.com?key=secret",
    "https://" + account + ".r2.cloudflarestorage.com@evil.example",
  ])("rejects unsafe S3 endpoints %s", (endpoint) =>
    expect(() => readR2Config({ ...env, R2_ENDPOINT: endpoint })).toThrow(
      "R2_ENDPOINT",
    ),
  );
  it.each([
    "http://glyphs.example.com",
    "https://user:secret@glyphs.example.com",
    "https://glyphs.example.com?secret=1",
    "not a URL",
  ])("rejects unsafe public URLs %s", (url) =>
    expect(() => readR2Config({ ...env, R2_PUBLIC_URL: url })).toThrow(),
  );
  it("supports documented jurisdiction endpoints", () =>
    expect(
      readR2Config({
        ...env,
        R2_ENDPOINT: `https://${account}.eu.r2.cloudflarestorage.com`,
      }).endpoint,
    ).toContain(".eu.r2."));
  it("never returns arbitrary SDK error messages", () => {
    const sdkError = new Error(
      "private-secret https://private-endpoint private-bucket",
    );
    expect(JSON.stringify(storageFailure(sdkError))).not.toContain("private-");
    for (const [name, code, status] of [
      ["AccessDenied", "R2_ACCESS_DENIED", 503],
      ["NoSuchBucket", "R2_BUCKET_UNAVAILABLE", 503],
      ["AbortError", "R2_TIMEOUT", 504],
    ] as const) {
      sdkError.name = name;
      expect(storageFailure(sdkError)).toMatchObject({ code, status });
    }
  });
  it("keeps real environment files ignored and the example eligible for tracking", () => {
    const result = spawnSync(
      "git",
      ["check-ignore", ".env", ".env.local", ".env.production", ".env.example"],
      { encoding: "utf8" },
    );
    expect(result.status).toBe(0);
    expect(result.stdout.trim().split("\n")).toEqual([
      ".env",
      ".env.local",
      ".env.production",
    ]);
    const tracked = spawnSync("git", ["ls-files", ".env", ".env.*"], {
      encoding: "utf8",
    });
    expect(tracked.status).toBe(0);
    expect(
      tracked.stdout
        .trim()
        .split("\n")
        .filter(Boolean)
        .every((name) => name === ".env.example"),
    ).toBe(true);
  });
});
describe("Unicode object names and alternatives", () => {
  it.each([
    ["6211.png", "我", 0],
    ["611B_alt.png", "愛", 1],
    ["611B_alt2.png", "愛", 2],
    ["glyphs/20000_alt12.png", "𠀀", 12],
  ])("parses %s", (key, character, variant) =>
    expect(parseCloudGlyphKey(key)).toMatchObject({ key, character, variant }),
  );
  it.each([
    "0611B.png",
    "611b.png",
    "611B.PNG",
    "D800.png",
    "110000.png",
    "611B_alt1.png",
    "611B_alt0.png",
    "611B_alt02.png",
    "611B_alt-2.png",
    "611B_alt9007199254740992.png",
    "../611B.png",
    "other/611B.png",
    "glyphs/nested/611B.png",
    "README.md",
  ])("ignores invalid %s", (key) => expect(parseCloudGlyphKey(key)).toBeNull());
  it("builds bucket-root public URLs without losing the object folder", () =>
    expect(
      publicGlyphUrl("https://glyphs.example.com/", "glyphs/611B_alt2.png"),
    ).toBe("https://glyphs.example.com/glyphs/611B_alt2.png"));
});
describe("R2 listing, errors and cache", () => {
  it("follows every S3 continuation page and retains all variants", async () => {
    const source = reader(
      output({
        Contents: [
          { Key: "611B_alt2.png", Size: 3 },
          { Key: "README.md", Size: 3 },
          {
            Key: "6211.png",
            Size: 4,
            LastModified: new Date("2026-11-24"),
            ETag: '"version1"',
          },
        ],
        IsTruncated: true,
        NextContinuationToken: "page2",
      }),
      output({
        Contents: [
          { Key: "611B.png", Size: 5 },
          { Key: "611B_alt.png", Size: 3 },
          { Key: "4E00.png", Size: 0 },
          { Key: "6211.png", Size: 4 },
        ],
      }),
    );
    const result = await scanCloudGlyphs(source, env.R2_PUBLIC_URL);
    expect(result.glyphs.map((g) => g.key)).toEqual([
      "611B.png",
      "611B_alt.png",
      "611B_alt2.png",
      "6211.png",
    ]);
    expect(result.ignoredObjects).toBe(2);
    expect(source.list).toHaveBeenNthCalledWith(
      2,
      "page2",
      1000,
      expect.any(AbortSignal),
    );
    expect(result.glyphs[3]).toMatchObject({
      etag: '"version1"',
      lastModified: "2026-11-24T00:00:00.000Z",
    });
  });
  it("returns an empty bucket as a valid empty snapshot", async () =>
    expect(
      (await scanCloudGlyphs(reader(output({})), env.R2_PUBLIC_URL)).glyphs,
    ).toEqual([]));
  it.each([undefined, "same"])(
    "rejects missing or repeating continuation tokens %s",
    async (token) => {
      const source = reader(
        output({ IsTruncated: true, NextContinuationToken: token }),
        output({ IsTruncated: true, NextContinuationToken: token }),
      );
      await expect(
        scanCloudGlyphs(source, env.R2_PUBLIC_URL),
      ).rejects.toMatchObject({ code: "R2_LIST_INCOMPLETE" });
    },
  );
  it("propagates failures without partial or local fallback", async () => {
    const source = reader(
      output({
        Contents: [{ Key: "6211.png", Size: 1 }],
        IsTruncated: true,
        NextContinuationToken: "2",
      }),
    );
    vi.mocked(source.list)
      .mockResolvedValueOnce(
        output({
          Contents: [{ Key: "6211.png", Size: 1 }],
          IsTruncated: true,
          NextContinuationToken: "2",
        }),
      )
      .mockRejectedValueOnce(
        Object.assign(new Error("secret"), { name: "AccessDenied" }),
      );
    await expect(
      scanCloudGlyphs(source, env.R2_PUBLIC_URL),
    ).rejects.toMatchObject({ code: "R2_ACCESS_DENIED" });
  });
  it("coalesces concurrent scans and re-scans after TTL for rename/overwrite visibility", async () => {
    let time = 0;
    const load = vi.fn(async () =>
      snapshot([glyph(load.mock.calls.length === 1 ? "611B.png" : "6211.png")]),
    );
    const repo = createGlyphRepository(load, () => time, 60);
    const [a, b] = await Promise.all([repo.snapshot(), repo.snapshot()]);
    expect(a).toBe(b);
    expect(load).toHaveBeenCalledTimes(1);
    time = 59;
    await repo.snapshot();
    expect(load).toHaveBeenCalledTimes(1);
    time = 60;
    expect((await repo.snapshot()).glyphs[0]!.key).toBe("6211.png");
    expect(load).toHaveBeenCalledTimes(2);
  });
  it("retries failed scans and does not serve expired snapshots after a failure", async () => {
    let time = 0;
    const load = vi.fn(async () => snapshot([glyph("611B.png")]));
    const repo = createGlyphRepository(load, () => time, 1);
    await repo.snapshot();
    time = 1;
    load.mockRejectedValueOnce(new Error("offline"));
    await expect(repo.snapshot()).rejects.toThrow("offline");
    await expect(repo.snapshot()).resolves.toMatchObject({
      glyphs: [{ key: "611B.png" }],
    });
  });
  it("connection check uses only a one-object read operation", async () => {
    const source = reader(output({}));
    await expect(checkR2Connection(source)).resolves.toMatchObject({
      ok: true,
      service: "r2",
    });
    expect(source.list).toHaveBeenCalledWith(
      undefined,
      1,
      expect.any(AbortSignal),
    );
  });
});
describe("search, pagination and the complete Generator index", () => {
  const data = snapshot(
    Array.from({ length: 95 }, (_, i) =>
      glyph(`${(0x4e00 + i).toString(16).toUpperCase()}.png`),
    ),
  );
  it.each([30, 40, 50])("supports page size %i", (size) => {
    const result = listCloudGlyphs(
      data,
      new URLSearchParams(`page=2&pageSize=${size}`),
    );
    expect(result.items[0]).toBe(data.glyphs[size]);
    expect(result.items).toHaveLength(Math.min(size, 95 - size));
    expect(result.total).toBe(95);
    expect(result.totalPages).toBe(Math.ceil(95 / size));
  });
  it("defaults to 30 and returns an empty out-of-range page", () => {
    expect(listCloudGlyphs(data, new URLSearchParams()).items).toHaveLength(30);
    expect(
      listCloudGlyphs(data, new URLSearchParams("page=999")).items,
    ).toEqual([]);
  });
  it.each(["愛", "611b", "U+611B", "611B.png", "611B_alt2.png"])(
    "searches %s",
    (q) => {
      const source = snapshot([
        glyph("611B.png"),
        glyph("611B_alt2.png"),
        glyph("6211.png"),
      ]);
      expect(
        listCloudGlyphs(source, new URLSearchParams({ q })).items.every(
          (g) => g.character === "愛",
        ),
      ).toBe(true);
      expect(
        listCloudGlyphs(source, new URLSearchParams({ q })).items.length,
      ).toBeGreaterThan(0);
    },
  );
  it.each([
    "page=0",
    "page=-1",
    "page=1.5",
    "page=1e3",
    "page=9007199254740992",
    "pageSize=20",
    "pageSize=31",
    "pageSize=",
    "page=1&page=2",
    "q=愛&q=我",
    "other=1",
  ])("rejects bad query %s", (query) =>
    expect(() => listCloudGlyphs(data, new URLSearchParams(query))).toThrow(
      CloudStorageError,
    ),
  );
  it("includes all characters and alternatives without UI pagination", () => {
    const index = buildGlyphIndex(
      snapshot([
        glyph("611B.png"),
        glyph("611B_alt.png"),
        glyph("6211_alt2.png"),
      ]),
    );
    expect(index.characters).toEqual(["愛", "我"]);
    expect(index.totalCharacters).toBe(2);
    expect(index.totalGlyphs).toBe(3);
    expect(index.entries[0]!.defaultKey).toBe("611B.png");
    expect(index.entries[1]!.defaultKey).toBe("6211_alt2.png");
    expect(index.entries[0]!.variants).toHaveLength(2);
  });
});
async function request(
  kind: "list" | "index" | "health",
  url: string,
  method = "GET",
  overrides: Partial<ApiDependencies> = {},
) {
  const headers: Record<string, string> = {};
  let body: string | undefined;
  const response = {
    setHeader: (name: string, value: string) => {
      headers[name] = value;
    },
    statusCode: 0,
    end: (value?: string) => {
      body = value;
    },
  };
  const dependencies: ApiDependencies = {
    snapshot: vi.fn(async () => snapshot([glyph("611B.png")])),
    health: vi.fn(async () => ({
      ok: true as const,
      service: "r2" as const,
      checkedAt: "now",
    })),
    ...overrides,
  };
  await createGlyphHandler(kind, dependencies)(
    { method, url } as IncomingMessage,
    response as unknown as ServerResponse,
  );
  return {
    status: response.statusCode,
    headers,
    body,
    json: body ? JSON.parse(body) : undefined,
    dependencies,
  };
}
describe("Vercel read-only HTTP handlers", () => {
  it.each(["list", "index", "health"] as const)(
    "returns JSON for %s",
    async (kind) => {
      const result = await request(kind, "/api/test");
      expect(result.status).toBe(200);
      expect(result.headers["Cache-Control"]).toBe("no-store");
      expect(result.headers["Content-Type"]).toContain("application/json");
    },
  );
  it.each(["POST", "PUT", "PATCH", "DELETE", "OPTIONS"])(
    "refuses %s without accessing storage",
    async (method) => {
      const result = await request("list", "/api/glyphs", method);
      expect(result.status).toBe(405);
      expect(result.headers.Allow).toBe("GET, HEAD");
      expect(result.dependencies.snapshot).not.toHaveBeenCalled();
    },
  );
  it("validates pagination before requesting storage", async () => {
    const result = await request("list", "/api/glyphs?pageSize=7");
    expect(result.status).toBe(400);
    expect(result.dependencies.snapshot).not.toHaveBeenCalled();
  });
  it.each(["index", "health"] as const)(
    "rejects partial-index parameters on %s",
    async (kind) =>
      expect((await request(kind, "/api/test?page=1")).status).toBe(400),
  );
  it("HEAD returns headers without a body", async () => {
    const result = await request("index", "/api/glyph-index", "HEAD");
    expect(result.status).toBe(200);
    expect(result.body).toBeUndefined();
  });
  it("sends sanitized SDK errors with a non-success status", async () => {
    const result = await request("list", "/api/glyphs", "GET", {
      snapshot: async () => {
        throw new Error("secret-access-key");
      },
    });
    expect(result.status).toBe(503);
    expect(result.json.error.code).toBe("R2_UNAVAILABLE");
    expect(result.body).not.toContain("secret-access-key");
  });
  it("keeps each Vercel API file a thin adapter", async () => {
    const endpoints = await Promise.all([
      import("../api/glyphs"),
      import("../api/glyph-index"),
      import("../api/glyphs/manifest"),
      import("../api/r2-health"),
    ]);
    for (const endpoint of endpoints) {
      expect(typeof endpoint.default).toBe("function");
    }
  });
});
it("never imports the R2 SDK or secrets into client code", () => {
  function files(path: string): string[] {
    return readdirSync(path, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory()
        ? files(resolve(path, entry.name))
        : [resolve(path, entry.name)],
    );
  }
  for (const file of files("src")) {
    const source = readFileSync(file, "utf8");
    expect(source).not.toMatch(
      /@aws-sdk|R2_SECRET_ACCESS_KEY|R2_ACCESS_KEY_ID|from\s+["'][^"']*server\//,
    );
  }
});

it("uses the configured SDK bucket, continuation token and abort signal", async () => {
  const send = vi
    .spyOn(S3Client.prototype, "send")
    .mockImplementation(async () => output({}));
  const source = createR2Reader(readR2Config(env));
  const signal = AbortSignal.timeout(1000);
  await source.list("next-page", 40, signal);
  const command = send.mock.calls[0]![0];
  expect(command).toBeInstanceOf(ListObjectsV2Command);
  expect(command.input).toMatchObject({
    Bucket: "private-bucket",
    MaxKeys: 40,
    ContinuationToken: "next-page",
  });
  expect(send.mock.calls[0]![1]).toEqual({ abortSignal: signal });
});
it("rejects an oversized index with JSON error instead of truncating it", async () => {
  const oversized = glyph("611B.png");
  oversized.url = "x".repeat(4_000_001);
  const result = await request("index", "/api/glyph-index", "GET", {
    snapshot: async () => snapshot([oversized]),
  });
  expect(result.status).toBe(503);
  expect(result.json.error.code).toBe("R2_RESPONSE_TOO_LARGE");
});

it("explains when a public r2.dev URL was entered as the S3 endpoint", () => {
  expect(() =>
    readR2Config({ ...env, R2_ENDPOINT: "https://pub-example.r2.dev" }),
  ).toThrow("R2_ENDPOINT 填成了 r2.dev 公開圖片網址");
  expect(() =>
    readR2Config({ ...env, R2_ENDPOINT: "https://pub-example.r2.dev" }),
  ).toThrow("R2_PUBLIC_URL");
});
it("identifies an invalid account ID independently of endpoint errors", () => {
  expect(() =>
    readR2Config({ ...env, R2_ACCOUNT_ID: "not-an-account-id" }),
  ).toThrow("R2_ACCOUNT_ID 必須是");
});
it.each(["ENOTFOUND", "EAI_AGAIN"])(
  "returns safe actionable DNS errors for %s",
  (code) => {
    const cause = Object.assign(
      new Error("private-secret private-bucket private-endpoint"),
      { code },
    );
    const result = storageFailure(new Error("private-access", { cause }));
    expect(result).toMatchObject({ code: "R2_DNS_ERROR", status: 503 });
    expect(result.message).toContain("DNS");
    expect(JSON.stringify(result)).not.toContain("private-");
  },
);
it.each(["ECONNREFUSED", "ENETUNREACH", "EHOSTUNREACH"])(
  "returns safe network errors for %s",
  (code) => {
    expect(
      storageFailure(Object.assign(new Error("private-secret"), { code })),
    ).toMatchObject({ code: "R2_NETWORK_ERROR", status: 503 });
  },
);
it("serves the canonical manifest endpoint with the complete variants index", async () => {
  const { default: handler } = await import("../api/glyphs/manifest");
  expect(typeof handler).toBe("function");
  const result = await request("index", "/api/glyphs/manifest");
  expect(result.status).toBe(200);
  expect(result.json).toMatchObject({
    totalCharacters: 1,
    totalGlyphs: 1,
    characters: ["愛"],
  });
  expect(result.json.entries[0].variants[0]).toMatchObject({
    filename: "611B.png",
    unicode: "611B",
    variant: 0,
  });
});

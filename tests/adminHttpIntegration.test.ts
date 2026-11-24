import { beforeAll, afterAll, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import { PNG } from "pngjs";
import {
  hashAdminPassword,
  readAdminConfig,
  requireAdmin,
  type AdminConfig,
} from "../server/admin/auth";
import { createSessionHandler } from "../server/admin/sessionHttp";
import { createGlyphBatchHandler } from "../server/admin/glyphBatch";
import { createGlyphWriteHandler } from "../server/admin/glyphHttp";
import { CloudStorageError } from "../server/errors";
import type { GlyphWriter } from "../server/admin/glyphWrites";
import type { ApiRequest } from "../server/admin/request";
let server: Server, base: string, config: AdminConfig;
const objects = new Map<string, Buffer>();
const password = "integration-test-password";
beforeAll(async () => {
  const hash = await hashAdminPassword(password);
  const store: GlyphWriter = {
    put: async (key, bytes, etag) => {
      if (objects.has(key) && !etag)
        throw new CloudStorageError("GLYPH_CONFLICT", "conflict", 409);
      objects.set(key, bytes);
    },
    remove: async (key) => {
      objects.delete(key);
    },
    download: async (key) => ({
      bytes: objects.get(key)!,
      contentType: "image/png",
    }),
    reindex: async () => {},
  };
  const deps = {
    authorize: (req: ApiRequest, mutation: boolean) =>
      requireAdmin(req, config, mutation),
    writer: () => store,
  };
  server = createServer((req, res) => {
    const path = new URL(req.url!, "http://localhost").pathname;
    const handler =
      path === "/api/admin/login"
        ? createSessionHandler(
            "login",
            () => config,
            () => {},
          )
        : path === "/api/admin/logout"
          ? createSessionHandler("logout", () => config)
          : path === "/api/admin/session"
            ? createSessionHandler("session", () => config)
            : path === "/api/glyphs"
              ? createGlyphWriteHandler("upload", deps)
              : path === "/api/glyphs/batch"
                ? createGlyphBatchHandler(deps)
                : createGlyphWriteHandler("delete", deps);
    void handler(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing port");
  base = `http://127.0.0.1:${address.port}`;
  config = readAdminConfig({
    ADMIN_PASSWORD_HASH: hash,
    ADMIN_SESSION_SECRET: "x".repeat(43),
    ADMIN_ALLOWED_ORIGIN: base,
  });
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
});
it("logs in, checks the cookie, creates/deletes a PNG and logs out through real HTTP", async () => {
  const headers = { "Content-Type": "application/json", Origin: base };
  const denied = await fetch(base + "/api/glyphs", {
    method: "POST",
    headers,
    body: "{}",
  });
  expect(denied.status).toBe(401);
  expect(objects.size).toBe(0);
  const login = await fetch(base + "/api/admin/login", {
    method: "POST",
    headers,
    body: JSON.stringify({ password }),
  });
  expect(login.status).toBe(200);
  const cookie = login.headers.get("set-cookie")!.split(";")[0]!;
  const session = await login.json();
  const status = await fetch(base + "/api/admin/session", {
    headers: { Cookie: cookie },
  });
  expect((await status.json()).authenticated).toBe(true);
  const image = new PNG({ width: 2, height: 3 });
  image.data.fill(255);
  const bytes = PNG.sync.write(image);
  const mutationHeaders = {
    ...headers,
    Cookie: cookie,
    "X-CSRF-Token": session.csrfToken,
  };
  const upload = await fetch(base + "/api/glyphs", {
    method: "POST",
    headers: mutationHeaders,
    body: JSON.stringify({
      filename: "611B.png",
      pngBase64: bytes.toString("base64"),
    }),
  });
  expect(upload.status).toBe(201);
  expect(objects.get("611B.png")).toEqual(bytes);
  const remove = await fetch(base + "/api/glyphs/611B.png", {
    method: "DELETE",
    headers: mutationHeaders,
    body: JSON.stringify({ key: "611B.png", expectedEtag: '"version1"' }),
  });
  expect(remove.status).toBe(200);
  expect(objects.size).toBe(0);
  const out = await fetch(base + "/api/admin/logout", {
    method: "POST",
    headers: mutationHeaders,
    body: "{}",
  });
  expect(out.status).toBe(200);
  expect(out.headers.get("set-cookie")).toContain("Max-Age=0");
});
it("rejects excessive raw login bodies before password verification", async () => {
  const response = await fetch(base + "/api/admin/login", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: base },
    body: JSON.stringify({ password: "x".repeat(20000) }),
  });
  expect(response.status).toBe(413);
});

it("protects raw HTTP batches with login, exact Origin and CSRF", async () => {
  const headers = { "Content-Type": "application/json", Origin: base };
  const login = await fetch(base + "/api/admin/login", {
    method: "POST",
    headers,
    body: JSON.stringify({ password }),
  });
  const cookie = login.headers.get("set-cookie")!.split(";")[0]!;
  const session = await login.json();
  const image = new PNG({ width: 2, height: 3 });
  image.data[3] = 255;
  const pngBase64 = PNG.sync.write(image).toString("base64");
  const body = JSON.stringify({
    items: [
      {
        id: 1,
        character: "你",
        filename: "4F60.png",
        key: "4F60.png",
        overwrite: false,
        pngBase64,
      },
    ],
  });
  const attempts: Record<string, string>[] = [
    {},
    { Cookie: cookie },
    {
      Cookie: cookie,
      "X-CSRF-Token": session.csrfToken,
      Origin: "https://other.example",
    },
  ];
  for (const custom of attempts) {
    const denied = await fetch(base + "/api/glyphs/batch", {
      method: "POST",
      headers: { ...headers, ...custom },
      body,
    });
    expect([401, 403]).toContain(denied.status);
    expect(objects.has("4F60.png")).toBe(false);
  }
  const saved = await fetch(base + "/api/glyphs/batch", {
    method: "POST",
    headers: { ...headers, Cookie: cookie, "X-CSRF-Token": session.csrfToken },
    body,
  });
  expect(saved.status).toBe(200);
  expect((await saved.json()).results[0].status).toBe("success");
  expect(PNG.sync.read(objects.get("4F60.png")!).data[7]).toBe(0);
  objects.clear();
});

import { beforeAll, afterEach, describe, expect, it, vi } from "vitest";
import type { ServerResponse } from "node:http";
import { readFileSync } from "node:fs";
import { PNG } from "pngjs";
import {
  readAdminConfig,
  hashAdminPassword,
  verifyPassword,
  createSession,
  parseSession,
  sessionFromRequest,
  requireAdmin,
  requireOrigin,
  createLoginLimiter,
  SESSION_SECONDS,
  type AdminConfig,
} from "../server/admin/auth";
import { createSessionHandler } from "../server/admin/sessionHttp";
import {
  createGlyphWriteHandler,
  type WriteDependencies,
} from "../server/admin/glyphHttp";
import { decodeUpload } from "../server/admin/png";
import { CloudStorageError } from "../server/errors";
import type { ApiRequest } from "../server/admin/request";
import { createGlyphRepository, scanCloudGlyphs } from "../server/glyphStorage";
import { GLYPH_REVISION_KEY } from "../server/r2";
let config: AdminConfig;
const password = "testing-password-long-enough";
beforeAll(async () => {
  config = readAdminConfig({
    ADMIN_PASSWORD_HASH: await hashAdminPassword(password),
    ADMIN_SESSION_SECRET: "a".repeat(43),
    ADMIN_ALLOWED_ORIGIN: "https://ink.example.com",
  });
});
afterEach(() => vi.restoreAllMocks());
function request(
  method = "POST",
  body: unknown = {},
  headers: Record<string, string> = {},
): ApiRequest {
  return {
    method,
    url: "/api/admin/login",
    headers: {
      "content-type": "application/json",
      origin: "https://ink.example.com",
      ...headers,
    },
    body,
    socket: { remoteAddress: "127.0.0.1" },
  } as unknown as ApiRequest;
}
function response() {
  const headers: Record<string, unknown> = {};
  let body: Buffer | string | undefined;
  const value = {
    statusCode: 0,
    setHeader: (k: string, v: unknown) => {
      headers[k] = v;
    },
    end: (b?: Buffer | string) => {
      body = b;
    },
  };
  return {
    value: value as unknown as ServerResponse,
    headers,
    get status() {
      return value.statusCode;
    },
    get body() {
      return body;
    },
    get json() {
      return body ? JSON.parse(body.toString()) : undefined;
    },
  };
}
function authenticated(
  method = "POST",
  body: unknown = {},
  url = "/api/glyphs",
) {
  const { session, token } = createSession(config);
  const req = request(method, body, {
    cookie: `${config.cookieName}=${token}`,
    "x-csrf-token": session.csrf,
  });
  req.url = url;
  return req;
}
function writer() {
  return {
    put: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
    download: vi.fn(async () => ({
      bytes: new Uint8Array([137, 80, 78, 71]),
      contentType: "image/png",
    })),
    reindex: vi.fn(async () => {}),
  };
}
const png = (alpha = 255) => {
  const p = new PNG({ width: 1, height: 1 });
  p.data.set([0, 0, 0, alpha]);
  return PNG.sync.write(p).toString("base64");
};
describe("admin password and signed sessions", () => {
  it("accepts eight-character passwords and rejects shorter passwords", async () => {
    await expect(hashAdminPassword("1234567")).rejects.toThrow("至少 8");
    const passwordHash = await hashAdminPassword("eight-ok");
    expect(await verifyPassword("eight-ok", { ...config, passwordHash })).toBe(
      true,
    );
  });
  it("uses salted password hashes, verifies without storing plaintext", async () => {
    expect(config.passwordHash).not.toContain(password);
    expect(await verifyPassword(password, config)).toBe(true);
    expect(await verifyPassword("incorrect", config)).toBe(false);
  });
  it("rejects missing, malformed or insecure production config", () => {
    expect(() => readAdminConfig({})).toThrow();
    expect(() =>
      readAdminConfig({
        ADMIN_PASSWORD_HASH: config.passwordHash,
        ADMIN_SESSION_SECRET: "short",
        ADMIN_ALLOWED_ORIGIN: config.origin,
      }),
    ).toThrow();
    for (const origin of [
      "http://example.com",
      "https://ink.example.com/path",
      "https://ink.example.com/",
    ])
      expect(() =>
        readAdminConfig({
          ADMIN_PASSWORD_HASH: config.passwordHash,
          ADMIN_SESSION_SECRET: config.secret,
          ADMIN_ALLOWED_ORIGIN: origin,
        }),
      ).toThrow();
    expect(() =>
      readAdminConfig({
        ADMIN_PASSWORD_HASH: config.passwordHash,
        ADMIN_SESSION_SECRET: config.secret,
        ADMIN_ALLOWED_ORIGIN: "http://localhost:3000",
        VERCEL_ENV: "production",
      }),
    ).toThrow();
  });
  it("expires sessions at four hours and refuses forged, malformed or duplicated cookies", () => {
    const now = 100000;
    const { token } = createSession(config, now);
    expect(parseSession(token, config, now)).not.toBeNull();
    expect(
      parseSession(token, config, now + SESSION_SECONDS * 1000),
    ).toBeNull();
    expect(parseSession(token + "x", config, now)).toBeNull();
    expect(parseSession("fake", config, now)).toBeNull();
    const forged = token.replace(token[0]!, token[0] === "a" ? "b" : "a");
    expect(parseSession(forged, config, now)).toBeNull();
    const req = request(
      "GET",
      {},
      {
        cookie: `${config.cookieName}=${token}; ${config.cookieName}=${token}`,
      },
    );
    expect(sessionFromRequest(req, config)).toBeNull();
  });
  it("invalidates old signatures on password or secret changes", () => {
    const { token } = createSession(config);
    expect(
      parseSession(token, { ...config, secret: "b".repeat(43) }),
    ).toBeNull();
    expect(
      parseSession(token, {
        ...config,
        passwordHash: config.passwordHash + "different",
      }),
    ).toBeNull();
  });
  it("requires exact Origin and session-bound CSRF for writes", () => {
    const req = authenticated();
    expect(() => requireAdmin(req, config, true)).not.toThrow();
    req.headers.origin = "https://ink.example.com.attacker.test";
    expect(() => requireAdmin(req, config, true)).toThrow("來源");
    req.headers.origin = config.origin;
    req.headers["x-csrf-token"] = "forged";
    expect(() => requireAdmin(req, config, true)).toThrow("驗證");
    delete req.headers.cookie;
    expect(() => requireAdmin(req, config, true)).toThrow("登入");
    expect(() =>
      requireOrigin(request("POST", {}, {}), {
        ...config,
        origin: "https://different.example.com",
      }),
    ).toThrow();
  });
  it("bounds attempts and resets only after the window", () => {
    let now = 0;
    const limiter = createLoginLimiter(() => now);
    for (let i = 0; i < 5; i++) limiter("ip");
    expect(() => limiter("ip")).toThrow("頻繁");
    now = 60000;
    expect(() => limiter("ip")).not.toThrow();
  });
});
describe("admin login/session/logout endpoints", () => {
  it("sets secure HttpOnly SameSite cookie and returns only CSRF plus expiration", async () => {
    const res = response();
    await createSessionHandler(
      "login",
      () => config,
      () => {},
    )(request("POST", { password }), res.value);
    expect(res.status).toBe(200);
    expect(String(res.headers["Set-Cookie"])).toContain(
      "HttpOnly; SameSite=Strict",
    );
    expect(String(res.headers["Set-Cookie"])).toContain("; Secure");
    expect(String(res.headers["Set-Cookie"])).toContain("Path=/");
    expect(res.json.authenticated).toBe(true);
    expect(res.json.csrfToken).toHaveLength(32);
    expect(JSON.stringify(res.json)).not.toContain(password);
    expect(res.json.token).toBeUndefined();
  });
  it("returns 401 for an incorrect password, never a session cookie", async () => {
    const res = response();
    await createSessionHandler(
      "login",
      () => config,
      () => {},
    )(request("POST", { password: "incorrect" }), res.value);
    expect(res.status).toBe(401);
    expect(res.headers["Set-Cookie"]).toBeUndefined();
  });
  it("rejects cross-origin login, bad JSON format and unsupported methods", async () => {
    for (const req of [
      request("POST", { password }, { origin: "https://evil.example" }),
      request("POST", { password }, { "content-type": "text/plain" }),
      request("GET"),
    ]) {
      const res = response();
      await createSessionHandler(
        "login",
        () => config,
        () => {},
      )(req, res.value);
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(res.headers["Set-Cookie"]).toBeUndefined();
    }
  });
  it("checks shared cookie on either tool and clears it at logout", async () => {
    const req = authenticated("GET");
    const session = response();
    await createSessionHandler("session", () => config)(req, session.value);
    expect(session.json.authenticated).toBe(true);
    req.method = "POST";
    const out = response();
    await createSessionHandler("logout", () => config)(req, out.value);
    expect(out.status).toBe(200);
    expect(String(out.headers["Set-Cookie"])).toContain("Max-Age=0");
  });
  it("returns authenticated false without a session and fails closed if not configured", async () => {
    const res = response();
    await createSessionHandler("session", () => config)(
      request("GET"),
      res.value,
    );
    expect(res.json).toEqual({ authenticated: false });
    const unavailable = response();
    await createSessionHandler("session", () => {
      throw new CloudStorageError(
        "ADMIN_NOT_CONFIGURED",
        "not configured",
        503,
      );
    })(request("GET"), unavailable.value);
    expect(unavailable.status).toBe(503);
  });
});
describe("protected PNG uploads and deletion", () => {
  const deps = (store = writer()): WriteDependencies => ({
    authorize: (req, mutation) => requireAdmin(req, config, mutation),
    writer: () => store,
  });
  it.each(["upload", "delete", "download", "reindex"] as const)(
    "blocks unauthenticated %s before touching R2",
    async (action) => {
      const store = writer(),
        res = response();
      const method =
        action === "delete" ? "DELETE" : action === "download" ? "GET" : "POST";
      await createGlyphWriteHandler(action, deps(store))(
        request(method),
        res.value,
      );
      expect(res.status).toBe(401);
      expect(store.put).not.toHaveBeenCalled();
      expect(store.remove).not.toHaveBeenCalled();
      expect(store.download).not.toHaveBeenCalled();
      expect(store.reindex).not.toHaveBeenCalled();
    },
  );
  it("rejects forged CSRF before any upload", async () => {
    const store = writer(),
      req = authenticated("POST", { filename: "611B.png", pngBase64: png() });
    req.headers["x-csrf-token"] = "forged";
    const res = response();
    await createGlyphWriteHandler("upload", deps(store))(req, res.value);
    expect(res.status).toBe(403);
    expect(store.put).not.toHaveBeenCalled();
  });
  it("uploads original PNG bytes without scaling or renaming", async () => {
    const store = writer(),
      base64 = png(),
      res = response();
    await createGlyphWriteHandler("upload", deps(store))(
      authenticated("POST", { filename: "611B_alt2.png", pngBase64: base64 }),
      res.value,
    );
    expect(res.status).toBe(201);
    expect(store.put).toHaveBeenCalledWith(
      "611B_alt2.png",
      Buffer.from(base64, "base64"),
      undefined,
    );
  });
  it("requires explicit overwrite and a valid ETag, preserves object folder", async () => {
    const store = writer(),
      res = response();
    await createGlyphWriteHandler("upload", deps(store))(
      authenticated("POST", {
        filename: "611B.png",
        key: "glyphs/611B.png",
        pngBase64: png(),
        overwrite: true,
        expectedEtag: '"version1"',
      }),
      res.value,
    );
    expect(res.status).toBe(200);
    expect(store.put).toHaveBeenCalledWith(
      "glyphs/611B.png",
      expect.any(Buffer),
      '"version1"',
    );
    const bad = response();
    await createGlyphWriteHandler("upload", deps(store))(
      authenticated("POST", {
        filename: "611B.png",
        pngBase64: png(),
        overwrite: true,
      }),
      bad.value,
    );
    expect(bad.status).toBe(400);
  });
  it.each([
    "../611B.png",
    "611b.png",
    "0611B.png",
    "611B_alt1.png",
    "D800.png",
  ])("rejects invalid filename %s", async (filename) => {
    const store = writer(),
      res = response();
    await createGlyphWriteHandler("upload", deps(store))(
      authenticated("POST", { filename, pngBase64: png() }),
      res.value,
    );
    expect(res.status).toBe(400);
    expect(store.put).not.toHaveBeenCalled();
  });
  it("refuses corrupt, blank and excessive PNG data", () => {
    expect(() => decodeUpload("not base64")).toThrow();
    expect(() => decodeUpload(png(0))).toThrow("透明");
    const bytes = Buffer.from(png(), "base64");
    bytes[bytes.length - 1] = bytes[bytes.length - 1]! ^ 1;
    expect(() => decodeUpload(bytes.toString("base64"))).toThrow();
    const huge = Buffer.from(png(), "base64");
    huge.writeUInt32BE(10000, 16);
    expect(() => decodeUpload(huge.toString("base64"))).toThrow("像素");
  });
  it("deletes only the requested matching Unicode path and expected ETag", async () => {
    const store = writer(),
      res = response();
    await createGlyphWriteHandler("delete", deps(store))(
      authenticated(
        "DELETE",
        { key: "glyphs/611B.png", expectedEtag: '"version1"' },
        "/api/glyphs/611B.png",
      ),
      res.value,
    );
    expect(res.status).toBe(200);
    expect(store.remove).toHaveBeenCalledWith("glyphs/611B.png", '"version1"');
    const bad = response();
    await createGlyphWriteHandler("delete", deps(store))(
      authenticated(
        "DELETE",
        { key: "6211.png", expectedEtag: '"version1"' },
        "/api/glyphs/611B.png",
      ),
      bad.value,
    );
    expect(bad.status).toBe(400);
  });
  it("downloads through the authenticated proxy with attachment headers", async () => {
    const store = writer(),
      res = response();
    await createGlyphWriteHandler("download", deps(store))(
      authenticated("GET", {}, "/api/admin/download?key=611B.png"),
      res.value,
    );
    expect(res.status).toBe(200);
    expect(res.headers["Content-Disposition"]).toBe(
      'attachment; filename="611B.png"',
    );
    expect(Buffer.isBuffer(res.body)).toBe(true);
  });
  it("propagates conflicts without exposing provider details", async () => {
    const store = writer();
    store.put.mockRejectedValueOnce(
      new CloudStorageError("GLYPH_CONFLICT", "refresh", 409),
    );
    const res = response();
    await createGlyphWriteHandler("upload", deps(store))(
      authenticated("POST", { filename: "611B.png", pngBase64: png() }),
      res.value,
    );
    expect(res.status).toBe(409);
  });
});
it("ignores the internal shared revision marker in glyph warnings", async () => {
  const snapshot = await scanCloudGlyphs(
    {
      list: async () => ({
        $metadata: {},
        Contents: [{ Key: GLYPH_REVISION_KEY, Size: 10 }],
      }),
    },
    "https://glyphs.example.com",
  );
  expect(snapshot.ignoredObjects).toBe(0);
  expect(snapshot.glyphs).toEqual([]);
});
it("does not cache an old scan that completes after invalidation", async () => {
  const resolves: ((value: {
    glyphs: [];
    generatedAt: string;
    ignoredObjects: number;
  }) => void)[] = [];
  const repo = createGlyphRepository(
    () => new Promise((resolve) => resolves.push(resolve)),
  );
  const first = repo.snapshot();
  repo.invalidate();
  const second = repo.snapshot();
  resolves[1]!({ glyphs: [], generatedAt: "new", ignoredObjects: 0 });
  await second;
  resolves[0]!({ glyphs: [], generatedAt: "old", ignoredObjects: 0 });
  await first;
  expect((await repo.snapshot()).generatedAt).toBe("new");
});
it("preserves environment hash text through dotenv without dollar expansion", () => {
  expect(config.passwordHash.startsWith("scrypt:")).toBe(true);
  expect(config.passwordHash).not.toContain("$");
});
it("rewrites only the two tool routes, leaving APIs and the public Generator intact", () => {
  const config = JSON.parse(readFileSync("vercel.json", "utf8"));
  expect(config.rewrites).toEqual([
    { source: "/glyphs", destination: "/index.html" },
    { source: "/upload-analyze", destination: "/index.html" },
  ]);
});

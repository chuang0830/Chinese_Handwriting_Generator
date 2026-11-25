import {
  createHmac,
  createHash,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
  type ScryptOptions,
} from "node:crypto";
import { promisify } from "node:util";
import type { IncomingMessage, ServerResponse } from "node:http";
import { CloudStorageError } from "../errors.js";
import { createMutationLimiter } from "./rateLimit.js";
const limitMutation = createMutationLimiter();
const scrypt = promisify(scryptCallback) as (
  password: string,
  salt: string,
  length: number,
  options: ScryptOptions,
) => Promise<Buffer>;
export const SESSION_SECONDS = 4 * 60 * 60;
export interface AdminConfig {
  passwordHash: string;
  secret: string;
  origin: string;
  secure: boolean;
  cookieName: string;
}
export interface AdminSession {
  v: 1;
  iat: number;
  exp: number;
  nonce: string;
  csrf: string;
}
export function readAdminConfig(
  env: NodeJS.ProcessEnv = process.env,
): AdminConfig {
  const passwordHash = env.ADMIN_PASSWORD_HASH,
    secret = env.ADMIN_SESSION_SECRET,
    origin = env.ADMIN_ALLOWED_ORIGIN;
  if (!passwordHash || !secret || !origin)
    throw new CloudStorageError(
      "ADMIN_NOT_CONFIGURED",
      "管理員登入尚未設定，請管理者設定登入環境變數。",
      503,
    );
  if (
    !/^scrypt:[A-Za-z0-9_-]{22}:[A-Za-z0-9_-]{86}$/.test(passwordHash) ||
    !/^[A-Za-z0-9_-]{43,128}$/.test(secret)
  )
    throw new CloudStorageError(
      "ADMIN_CONFIG_INVALID",
      "管理員密碼雜湊或簽章金鑰設定不正確。",
      503,
    );
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    throw new CloudStorageError(
      "ADMIN_CONFIG_INVALID",
      "ADMIN_ALLOWED_ORIGIN 網址不正確。",
      503,
    );
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (
    url.origin !== origin ||
    url.username ||
    url.password ||
    (url.protocol !== "https:" &&
      !(url.protocol === "http:" && local && env.VERCEL_ENV !== "production"))
  )
    throw new CloudStorageError(
      "ADMIN_CONFIG_INVALID",
      "管理員來源必須是 HTTPS origin；僅本機開發可使用 HTTP。",
      503,
    );
  const secure = url.protocol === "https:";
  return {
    passwordHash,
    secret,
    origin,
    secure,
    cookieName: secure ? "__Host-ink_admin" : "ink_admin_dev",
  };
}
export async function hashAdminPassword(password: string): Promise<string> {
  if (password.length < 8 || Buffer.byteLength(password) > 128)
    throw new Error("管理員密碼需至少 8 個字元，最多 128 bytes。");
  const salt = randomBytes(16).toString("base64url");
  const hash = (await scrypt(password, salt, 64, {
    N: 32768,
    r: 8,
    p: 3,
    maxmem: 64 * 1024 * 1024,
  })) as Buffer;
  return `scrypt:${salt}:${hash.toString("base64url")}`;
}
export async function verifyPassword(
  password: string,
  config: AdminConfig,
): Promise<boolean> {
  if (!password || Buffer.byteLength(password) > 128) return false;
  const [, salt, expected] = config.passwordHash.split(":");
  const actual = (await scrypt(password, salt!, 64, {
    N: 32768,
    r: 8,
    p: 3,
    maxmem: 64 * 1024 * 1024,
  })) as Buffer;
  return timingSafeEqual(actual, Buffer.from(expected!, "base64url"));
}
function sign(body: string, config: AdminConfig) {
  return createHmac("sha256", config.secret)
    .update(body)
    .update(createHash("sha256").update(config.passwordHash).digest())
    .digest("base64url");
}
export function equal(a: string, b: string) {
  const x = Buffer.from(a),
    y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
export function createSession(config: AdminConfig, now = Date.now()) {
  const iat = Math.floor(now / 1000);
  const session: AdminSession = {
    v: 1,
    iat,
    exp: iat + SESSION_SECONDS,
    nonce: randomBytes(24).toString("base64url"),
    csrf: randomBytes(24).toString("base64url"),
  };
  const body = Buffer.from(JSON.stringify(session)).toString("base64url");
  return { session, token: `${body}.${sign(body, config)}` };
}
export function parseSession(
  token: string,
  config: AdminConfig,
  now = Date.now(),
): AdminSession | null {
  if (token.length > 2048 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(token))
    return null;
  const [body, signature] = token.split(".");
  if (!equal(signature!, sign(body!, config))) return null;
  try {
    const session = JSON.parse(
      Buffer.from(body!, "base64url").toString(),
    ) as AdminSession;
    const seconds = Math.floor(now / 1000);
    if (
      session.v !== 1 ||
      !Number.isInteger(session.iat) ||
      !Number.isInteger(session.exp) ||
      session.iat > seconds + 30 ||
      session.exp <= seconds ||
      session.exp - session.iat !== SESSION_SECONDS ||
      !/^[A-Za-z0-9_-]{32}$/.test(session.nonce) ||
      !/^[A-Za-z0-9_-]{32}$/.test(session.csrf)
    )
      return null;
    return session;
  } catch {
    return null;
  }
}
export function sessionFromRequest(
  request: IncomingMessage,
  config: AdminConfig,
): AdminSession | null {
  const cookies = (request.headers.cookie ?? "")
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part.startsWith(`${config.cookieName}=`));
  if (cookies.length !== 1) return null;
  return parseSession(cookies[0]!.slice(config.cookieName.length + 1), config);
}
export function setSessionCookie(
  response: ServerResponse,
  config: AdminConfig,
  token: string | null,
) {
  response.setHeader(
    "Set-Cookie",
    `${config.cookieName}=${token ?? ""}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${token ? SESSION_SECONDS : 0}${config.secure ? "; Secure" : ""}`,
  );
}
export function requireOrigin(request: IncomingMessage, config: AdminConfig) {
  if (request.headers.origin !== config.origin)
    throw new CloudStorageError("INVALID_ORIGIN", "此操作來源不被允許。", 403);
}
export function requireAdmin(
  request: IncomingMessage,
  config = readAdminConfig(),
  mutation = false,
): AdminSession {
  const session = sessionFromRequest(request, config);
  if (!session)
    throw new CloudStorageError("UNAUTHORIZED", "請先登入管理員。", 401);
  if (mutation) {
    requireOrigin(request, config);
    const token = request.headers["x-csrf-token"];
    if (typeof token !== "string" || !equal(token, session.csrf))
      throw new CloudStorageError(
        "INVALID_CSRF",
        "登入驗證已失效，請重新整理後再試。",
        403,
      );
    limitMutation(session.nonce);
  }
  return session;
}
/** Per-instance defense only. Production also needs the documented Vercel WAF login rule. */
export function createLoginLimiter(now = Date.now) {
  const attempts = new Map<string, { count: number; until: number }>();
  return (ip: string) => {
    const time = now();
    for (const [key, value] of attempts)
      if (value.until <= time) attempts.delete(key);
    const key = createHash("sha256").update(ip).digest("hex");
    const value = attempts.get(key) ?? { count: 0, until: time + 60000 };
    if (value.count >= 5 || (!attempts.has(key) && attempts.size >= 10000))
      throw new CloudStorageError(
        "LOGIN_RATE_LIMIT",
        "登入嘗試過於頻繁，請稍後再試。",
        429,
      );
    value.count++;
    attempts.set(key, value);
  };
}

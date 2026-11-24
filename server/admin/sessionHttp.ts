import type { ServerResponse } from "node:http";
import {
  readAdminConfig,
  sessionFromRequest,
  createSession,
  setSessionCookie,
  verifyPassword,
  requireOrigin,
  requireAdmin,
  createLoginLimiter,
  type AdminConfig,
} from "./auth.js";
import { CloudStorageError } from "../errors.js";
import {
  json,
  failure,
  readJson,
  requireMethod,
  type ApiRequest,
} from "./request.js";
const limit = createLoginLimiter();
let activeLogins = 0;
export function createSessionHandler(
  action: "login" | "session" | "logout",
  configProvider: () => AdminConfig = readAdminConfig,
  limiter = limit,
) {
  return async (request: ApiRequest, response: ServerResponse) => {
    try {
      requireMethod(request, response, action === "session" ? "GET" : "POST");
      const config = configProvider();
      if (action === "session") {
        const session = sessionFromRequest(request, config);
        json(
          response,
          200,
          session
            ? {
                authenticated: true,
                csrfToken: session.csrf,
                expiresAt: session.exp * 1000,
              }
            : { authenticated: false },
        );
        return;
      }
      if (action === "logout") {
        requireAdmin(request, config, true);
        setSessionCookie(response, config, null);
        json(response, 200, { authenticated: false });
        return;
      }
      requireOrigin(request, config);
      // x-forwarded-for is platform-provided in Vercel. Never echo or persist the raw IP.
      const forwarded = request.headers["x-forwarded-for"];
      const ip =
        typeof forwarded === "string"
          ? forwarded.split(",")[0]!.trim()
          : (request.socket?.remoteAddress ?? "local");
      limiter(ip);
      const body = await readJson(request);
      if (activeLogins >= 2)
        throw new CloudStorageError(
          "LOGIN_RATE_LIMIT",
          "登入服務忙碌，請稍後再試。",
          429,
        );
      let valid = false;
      activeLogins++;
      try {
        valid =
          typeof body.password === "string" &&
          (await verifyPassword(body.password, config));
      } finally {
        activeLogins--;
      }
      if (!valid)
        throw new CloudStorageError(
          "INVALID_CREDENTIALS",
          "管理員密碼不正確。",
          401,
        );
      const { token, session } = createSession(config);
      setSessionCookie(response, config, token);
      json(response, 200, {
        authenticated: true,
        csrfToken: session.csrf,
        expiresAt: session.exp * 1000,
      });
    } catch (error) {
      if (error instanceof CloudStorageError && error.status === 429)
        response.setHeader("Retry-After", "60");
      failure(response, error);
    }
  };
}

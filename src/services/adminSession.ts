import { shallowRef } from "vue";
export interface BrowserAdminSession {
  authenticated: true;
  csrfToken: string;
  expiresAt: number;
}
export const adminSession = shallowRef<BrowserAdminSession | null>(null);
let generation = 0;
export class AdminApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code: string,
  ) {
    super(message);
  }
}
export async function adminFetch(
  path: string,
  options: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(options.headers);
  if (options.method && !["GET", "HEAD"].includes(options.method)) {
    headers.set("Content-Type", "application/json");
    if (adminSession.value)
      headers.set("X-CSRF-Token", adminSession.value.csrfToken);
  }
  const response = await fetch(
    `${import.meta.env.BASE_URL}${path.replace(/^\//, "")}`,
    {
      ...options,
      headers,
      credentials: "same-origin",
      cache: "no-store",
      signal: options.signal ?? AbortSignal.timeout(25000),
    },
  );
  if (!response.ok) {
    if (response.status === 401) {
      generation++;
      adminSession.value = null;
    }
    let message = "操作失敗，請稍後重試。",
      code = "REQUEST_FAILED";
    try {
      const body = await response.json();
      message = body.error?.message ?? message;
      code = body.error?.code ?? code;
    } catch {
      /* Keep a controlled message for non-JSON platform errors. */
    }
    throw new AdminApiError(message, response.status, code);
  }
  return response;
}
export async function adminJson<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  return (await adminFetch(path, options)).json() as Promise<T>;
}
export async function checkAdminSession() {
  const current = generation;
  const value = await adminJson<BrowserAdminSession | { authenticated: false }>(
    "api/admin/session",
  );
  if (current === generation)
    adminSession.value = value.authenticated ? value : null;
  return adminSession.value;
}
export async function loginAdmin(password: string) {
  const current = ++generation;
  const value = await adminJson<BrowserAdminSession>("api/admin/login", {
    method: "POST",
    body: JSON.stringify({ password }),
  });
  if (current === generation) adminSession.value = value;
}
export async function logoutAdmin() {
  const current = ++generation;
  await adminJson("api/admin/logout", { method: "POST", body: "{}" });
  if (current === generation) adminSession.value = null;
}

import { afterEach, expect, it, vi } from "vitest";
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});
const session = {
  authenticated: true as const,
  csrfToken: "csrf-value",
  expiresAt: Date.now() + 60000,
};
it("keeps CSRF only in memory and attaches it with same-origin credentials", async () => {
  const fetch = vi.fn(async () => new Response("{}", { status: 200 }));
  vi.stubGlobal("fetch", fetch);
  const { adminSession, adminFetch } =
    await import("../src/services/adminSession");
  adminSession.value = session;
  await adminFetch("api/glyphs", { method: "POST", body: "{}" });
  const options = (fetch.mock.calls[0] as unknown as [string, RequestInit])[1];
  expect(options.credentials).toBe("same-origin");
  expect(new Headers(options.headers).get("x-csrf-token")).toBe(
    session.csrfToken,
  );
});
it("clears auth on 401 and never converts unauthorized errors into success", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            error: { code: "UNAUTHORIZED", message: "登入過期" },
          }),
          { status: 401 },
        ),
    ),
  );
  const { adminSession, adminFetch } =
    await import("../src/services/adminSession");
  adminSession.value = session;
  await expect(adminFetch("api/admin/download")).rejects.toMatchObject({
    status: 401,
  });
  expect(adminSession.value).toBeNull();
});
it("does not let an old session check restore access after logout", async () => {
  let resolve: (value: Response) => void = () => {};
  const fetch = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    )
    .mockResolvedValueOnce(
      new Response('{"authenticated":false}', { status: 200 }),
    );
  vi.stubGlobal("fetch", fetch);
  const { adminSession, checkAdminSession, logoutAdmin } =
    await import("../src/services/adminSession");
  adminSession.value = session;
  const pending = checkAdminSession();
  await logoutAdmin();
  resolve(new Response(JSON.stringify(session), { status: 200 }));
  await pending;
  expect(adminSession.value).toBeNull();
});

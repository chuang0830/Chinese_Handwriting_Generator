import { createHash } from "node:crypto";
import { CloudStorageError } from "../errors.js";

/** Per-function-instance backstop. Global enforcement still belongs in the platform WAF. */
export function createMutationLimiter(now = Date.now, limit = 600) {
  const windows = new Map<string, { count: number; until: number }>();
  return (sessionNonce: string) => {
    const time = now();
    for (const [key, window] of windows)
      if (window.until <= time) windows.delete(key);
    const key = createHash("sha256").update(sessionNonce).digest("hex");
    if (!windows.has(key) && windows.size >= 1000)
      throw new CloudStorageError(
        "ADMIN_RATE_LIMIT",
        "操作過於頻繁，請稍後重試。",
        429,
      );
    const window = windows.get(key) ?? { count: 0, until: time + 60000 };
    if (window.count >= limit)
      throw new CloudStorageError(
        "ADMIN_RATE_LIMIT",
        "操作過於頻繁，請等待一分鐘後重試。",
        429,
      );
    window.count++;
    windows.set(key, window);
  };
}

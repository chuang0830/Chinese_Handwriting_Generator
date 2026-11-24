import { createServer } from "vite";
import { readFile, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import process from "node:process";
import console from "node:console";
if (!process.stdin.isTTY) {
  console.error("請在本機互動式 Terminal 執行，密碼不接受命令列參數。");
  process.exit(1);
}
async function password(prompt) {
  process.stdout.write(prompt);
  process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdin.setEncoding("utf8");
  return new Promise((resolve, reject) => {
    let value = "";
    const finish = () => {
      process.stdin.off("data", data);
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdout.write("\n");
    };
    const data = (chunk) => {
      for (const ch of chunk) {
        if (ch === "\u0003") {
          finish();
          reject(new Error("已取消。"));
          return;
        }
        if (ch === "\r" || ch === "\n") {
          finish();
          resolve(value);
          return;
        }
        if (ch === "\u007f" || ch === "\b") {
          value = Array.from(value).slice(0, -1).join("");
        } else if (ch >= " ") {
          value += ch;
        }
      }
    };
    process.stdin.on("data", data);
  });
}
let server;
try {
  const first = await password("設定管理員密碼（至少 8 字元，輸入不顯示）：");
  const second = await password("再次輸入密碼：");
  if (first !== second) throw new Error("兩次密碼不一致，未更新設定。");
  server = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false, watch: null },
    appType: "custom",
  });
  const { hashAdminPassword } = await server.ssrLoadModule(
    "/server/admin/auth.ts",
  );
  const hash = await hashAdminPassword(first),
    secret = randomBytes(32).toString("base64url");
  let source = "";
  try {
    source = await readFile(".env.local", "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const names = [
    "ADMIN_PASSWORD_HASH",
    "ADMIN_SESSION_SECRET",
    "ADMIN_ALLOWED_ORIGIN",
  ];
  source = source
    .split(/\r?\n/)
    .filter(
      (line) =>
        !names.some((name) =>
          new RegExp(`^\\s*(?:export\\s+)?${name}\\s*=`).test(line),
        ),
    )
    .join("\n")
    .trimEnd();
  // Colon-separated hashes are safe with dotenv expansion.
  await writeFile(
    ".env.local",
    source +
      `\nADMIN_PASSWORD_HASH='${hash}'\nADMIN_SESSION_SECRET='${secret}'\nADMIN_ALLOWED_ORIGIN='http://localhost:3000'\n`,
    { mode: 0o600 },
  );
  console.log(
    "已將密碼雜湊、簽章金鑰與本機來源寫入 .env.local；未儲存明碼密碼。",
  );
  console.log(
    "請在 Vercel 設定相同的 ADMIN_PASSWORD_HASH、ADMIN_SESSION_SECRET，並將 ADMIN_ALLOWED_ORIGIN 設為正式網站 origin。重新執行設定會使舊登入失效。",
  );
} catch (error) {
  console.error(error instanceof Error ? error.message : "設定失敗。");
  process.exitCode = 1;
} finally {
  await server?.close();
}

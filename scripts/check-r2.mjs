// Vite provides the existing TypeScript loader; this script never starts a web server.
import { createServer, loadEnv } from "vite";
import process from "node:process";
import console from "node:console";
const names = [
  "R2_ACCOUNT_ID",
  "R2_ACCESS_KEY_ID",
  "R2_SECRET_ACCESS_KEY",
  "R2_BUCKET_NAME",
  "R2_ENDPOINT",
  "R2_PUBLIC_URL",
];
const fileEnv = loadEnv("development", process.cwd(), "R2_");
for (const name of names)
  if (!process.env[name] && fileEnv[name]) process.env[name] = fileEnv[name];
const server = await createServer({
  configFile: false,
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, watch: null },
  appType: "custom",
});
try {
  const { getR2Runtime, checkR2Connection } =
    await server.ssrLoadModule("/server/r2.ts");
  const status = await checkR2Connection(getR2Runtime().reader);
  console.log(`R2 連線成功：已驗證儲存桶列舉權限（${status.checkedAt}）。`);
  console.log(
    "這不代表公開 PNG 網址與瀏覽器 CORS 已驗證；請依 README 完成遷移前驗收。",
  );
} catch (error) {
  // Only application-controlled errors may be printed, never raw SDK error objects.
  const { storageFailure } = await server.ssrLoadModule("/server/errors.ts");
  const failure = storageFailure(error);
  console.error(`${failure.code}: ${failure.message}`);
  process.exitCode = 1;
} finally {
  await server.close();
}

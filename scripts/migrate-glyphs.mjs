import { createServer, loadEnv } from "vite";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import process from "node:process";
import console from "node:console";
const args = process.argv.slice(2);
if (
  args.some((arg) => !["--apply", "--remove-local"].includes(arg)) ||
  (args.includes("--remove-local") && !args.includes("--apply"))
)
  throw new Error("用法：yarn glyphs:migrate [--apply [--remove-local]]");
const env = loadEnv("development", process.cwd(), "R2_");
for (const [name, value] of Object.entries(env))
  if (!process.env[name]) process.env[name] = value;
const server = await createServer({
  configFile: false,
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, watch: null },
  appType: "custom",
});
try {
  const { migrateGlyphs } = await server.ssrLoadModule(
    "/tooling/glyphMigration.ts",
  );
  const { r2MigrationStore } = await server.ssrLoadModule(
    "/tooling/r2MigrationStore.ts",
  );
  const policy = JSON.parse(
    await readFile("glyph-migration-policy.json", "utf8"),
  );
  if (
    !Array.isArray(policy.keepR2) ||
    policy.keepR2.some((name) => typeof name !== "string")
  )
    throw new Error("Invalid migration policy");
  const report = await migrateGlyphs("public/glyphs", r2MigrationStore(), {
    keepRemote: policy.keepR2,
    apply: args.includes("--apply"),
    removeLocal: args.includes("--remove-local"),
  });
  await mkdir("migration-reports", { recursive: true });
  await writeFile(
    "migration-reports/glyph-migration.json",
    JSON.stringify(report, null, 2),
  );
  console.log(
    JSON.stringify(
      {
        local: report.localCount,
        remote: report.remoteCount,
        missing: report.items.filter((i) => i.status === "missing").length,
        conflicts: report.items
          .filter((i) => i.status === "conflict")
          .map((i) => i.filename),
        complete: report.complete,
        retainedR2: report.items
          .filter((item) => item.status === "retained-r2")
          .map((item) => item.filename),
        localRemoved: report.localRemoved,
        report: "migration-reports/glyph-migration.json",
      },
      null,
      2,
    ),
  );
  if (report.items.some((i) => i.status === "conflict")) {
    console.error(
      "同名圖檔內容不同，未上傳或刪除。請先確認版本，或將需保留的版本依 _alt 規則命名。",
    );
    process.exitCode = 1;
  }
} catch (error) {
  const { CloudStorageError } = await server.ssrLoadModule("/server/errors.ts");
  const { GlyphMigrationError } = await server.ssrLoadModule(
    "/tooling/glyphMigration.ts",
  );
  console.error(
    error instanceof GlyphMigrationError
      ? error.message
      : error instanceof CloudStorageError
        ? `${error.code}: ${error.message}`
        : "遷移或驗證失敗，未清理本地字庫。請檢查連線、權限、PNG 與 CORS 設定。",
  );
  process.exitCode = 1;
} finally {
  await server.close();
}

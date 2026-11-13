import { readdirSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import type { Plugin, ViteDevServer } from "vite";
import { parseGlyphFilename } from "../src/utils/glyphInventory";

export function scanGlyphDirectory(directory: string) {
  const characters: string[] = [];
  const warnings: string[] = [];
  try {
    for (const file of readdirSync(directory, { withFileTypes: true }).sort(
      (a, b) => a.name.localeCompare(b.name),
    )) {
      if (!/\.png$/i.test(file.name)) continue;
      const entry = parseGlyphFilename(file.name);
      if (!file.isFile() || !entry) {
        warnings.push(
          `已忽略 ${file.name}：請使用有效 Unicode 碼點的大寫十六進位檔名（例如 611B.png，不含前導零）。`,
        );
      } else characters.push(entry.character);
    }
  } catch (error) {
    warnings.push(
      `無法讀取字庫資料夾：${error instanceof Error ? error.message : String(error)}`,
    );
  }
  return { characters, warnings };
}

export function glyphManifestPlugin(): Plugin {
  const moduleId = "\0glyph-manifest";
  let directory = "";
  let development = false;
  const invalidate = (server: ViteDevServer) => {
    const module = server.moduleGraph.getModuleById(moduleId);
    if (module) server.moduleGraph.invalidateModule(module);
    server.ws.send({ type: "full-reload" });
  };
  return {
    name: "glyph-manifest",
    configResolved(config) {
      directory = resolve(config.publicDir, "glyphs");
      development = config.command === "serve";
    },
    resolveId(id) {
      if (id === "virtual:glyph-manifest") return moduleId;
    },
    load(id) {
      if (id !== moduleId) return;
      const inventory = scanGlyphDirectory(directory);
      for (const warning of inventory.warnings) this.warn(warning);
      return `export default ${JSON.stringify(inventory.characters)}; export const warnings = ${JSON.stringify(development ? inventory.warnings : [])};`;
    },
    configureServer(server) {
      server.watcher.add(directory);
      const onChange = (_event: string, path: string) => {
        const child = relative(directory, path);
        if (
          child &&
          !child.startsWith("..") &&
          !isAbsolute(child) &&
          /\.png$/i.test(child)
        )
          invalidate(server);
      };
      const rescan = () => invalidate(server);
      server.watcher.on("all", onChange);
      server.ws.on("glyph-manager:rescan", rescan);
      server.httpServer?.once("close", () => {
        server.watcher.off("all", onChange);
        server.ws.off("glyph-manager:rescan", rescan);
      });
    },
  };
}

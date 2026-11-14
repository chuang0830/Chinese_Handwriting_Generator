import { afterEach, describe, expect, it, vi } from "vitest";
import { parse, compileScript, compileTemplate } from "vue/compiler-sfc";
import type { ResolvedConfig, ViteDevServer } from "vite";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  readdirSync,
  readFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import {
  parseGlyphFilename,
  describeGlyph,
  searchGlyphs,
  glyphStatistics,
} from "../src/utils/glyphInventory";
import {
  scanGlyphDirectory,
  glyphManifestPlugin,
} from "../tooling/glyphManifest";
import { phrases } from "../src/data/phrases";
const temporary: string[] = [];
afterEach(() => {
  for (const path of temporary.splice(0))
    rmSync(path, { recursive: true, force: true });
});
function directory() {
  const path = mkdtempSync(join(tmpdir(), "glyph-manager-test-"));
  temporary.push(path);
  return path;
}

describe("glyph filename parsing", () => {
  it("decodes BMP and supplementary Unicode without UTF-16 truncation", () => {
    expect(parseGlyphFilename("611B.png")).toEqual({
      character: "愛",
      unicode: "611B",
      filename: "611B.png",
    });
    expect(parseGlyphFilename("20000.png")?.character).toBe("𠀀");
    expect(parseGlyphFilename("10FFFF.png")?.character.codePointAt(0)).toBe(
      0x10ffff,
    );
  });
  it.each([
    "love.png",
    "611b.png",
    "0611B.png",
    "110000.png",
    "D800.png",
    "DFFF.png",
    "611B.PNG",
    "611B.png.exe",
    "../611B.png",
    "",
    "-1.png",
  ])("safely rejects %s", (name) =>
    expect(parseGlyphFilename(name)).toBeNull(),
  );
});

describe("search and completion", () => {
  const entries = ["我", "愛", "𠀀"].map(describeGlyph);
  it.each(["愛", "611B", "611b", "611B.png", " U+611b "])(
    "finds 愛 using %s",
    (query) =>
      expect(searchGlyphs(entries, query).map((e) => e.character)).toEqual([
        "愛",
      ]),
  );
  it("supports empty and unmatched queries", () => {
    expect(searchGlyphs(entries, " ")).toHaveLength(3);
    expect(searchGlyphs(entries, "不存在")).toEqual([]);
  });
  it("counts unique required glyphs rather than files unrelated to phrases", () => {
    expect(
      glyphStatistics(
        [{ chinese: "我愛你 我\n" }, { chinese: "𠀀愛" }],
        ["我", "愛", "好", "我"],
      ),
    ).toEqual({
      total: 3,
      required: 4,
      completed: 2,
      missing: [describeGlyph("你"), describeGlyph("𠀀")],
    });
  });
  it("derives requirements from the actual phrase dataset", () => {
    const required = new Set(phrases.flatMap((p) => Array.from(p.chinese)));
    const stats = glyphStatistics(phrases, ["我"]);
    expect(stats.required).toBe(required.size);
    expect(stats.completed).toBe(1);
    expect(stats.missing).toHaveLength(required.size - 1);
  });
});

describe("filesystem inventory", () => {
  it("discovers newly added PNGs on the next scan", () => {
    const path = directory();
    writeFileSync(join(path, "6211.png"), "");
    expect(scanGlyphDirectory(path).characters).toEqual(["我"]);
    writeFileSync(join(path, "611B.png"), "");
    expect(scanGlyphDirectory(path).characters).toEqual(["愛", "我"]);
  });
  it("ignores malformed names and directories, and reports warnings", () => {
    const path = directory();
    for (const name of ["love.png", "611b.png", "D800.png", "110000.png"])
      writeFileSync(join(path, name), "");
    mkdirSync(join(path, "4F60.png"));
    writeFileSync(join(path, "README.md"), "");
    expect(scanGlyphDirectory(path)).toEqual({
      characters: [],
      warnings: expect.any(Array),
    });
    expect(scanGlyphDirectory(path).warnings).toHaveLength(5);
  });
  it("handles a missing directory", () =>
    expect(
      scanGlyphDirectory(join(directory(), "missing")).warnings,
    ).toHaveLength(1));
});

it("excludes the manager page, styles and dynamic import from real production output", () => {
  const outDir = directory();
  const result = spawnSync(
    process.execPath,
    [resolve("node_modules/vite/bin/vite.js"), "build", "--outDir", outDir],
    { encoding: "utf8", env: { ...process.env, NODE_ENV: "production" } },
  );
  expect(result.status, result.stderr).toBe(0);
  const assets = readdirSync(join(outDir, "assets"));
  const contents = assets
    .map((file) => readFileSync(join(outDir, "assets", file), "utf8"))
    .join("\n");
  expect(contents.includes("glyph-manager:rescan")).toBe(false);
  expect(contents.includes("字庫管理")).toBe(false);
  for (const marker of [
    "upload-analyze",
    "Upload & Analyze",
    "handwriting_selected.zip",
    "ag-psd",
    "jszip",
  ])
    expect(contents).not.toContain(marker);
  expect(assets.some((file) => /UploadAnalyze|psd\.worker/.test(file))).toBe(
    false,
  );
  expect(contents.includes(".glyph-manager")).toBe(false);
  expect(assets.some((file) => /GlyphManager|GlyphCard/.test(file))).toBe(
    false,
  );
}, 20000);

it("invalidates the manifest on PNG changes and explicit rescans", () => {
  const root = directory();
  const plugin = glyphManifestPlugin();
  if (
    typeof plugin.configResolved !== "function" ||
    typeof plugin.configureServer !== "function"
  )
    throw new Error("Missing plugin hooks");
  plugin.configResolved({
    publicDir: root,
    command: "serve",
  } as ResolvedConfig);
  const onFile = vi.fn();
  const onMessage = vi.fn();
  const module = {};
  const invalidateModule = vi.fn();
  const send = vi.fn();
  const server = {
    watcher: { add: vi.fn(), on: onFile },
    moduleGraph: { getModuleById: () => module, invalidateModule },
    ws: { on: onMessage, send },
  } as unknown as ViteDevServer;
  plugin.configureServer.call({} as never, server);
  const fileChanged = onFile.mock.calls[0]![1] as (
    event: string,
    path: string,
  ) => void;
  fileChanged("add", join(root, "glyphs", "611B.png"));
  expect(invalidateModule).toHaveBeenCalledWith(module);
  expect(send).toHaveBeenCalledWith({ type: "full-reload" });
  send.mockClear();
  fileChanged("change", join(root, "README.md"));
  expect(send).not.toHaveBeenCalled();
  expect(onMessage.mock.calls[0]![0]).toBe("glyph-manager:rescan");
  const rescan = onMessage.mock.calls[0]![1] as () => void;
  rescan();
  expect(send).toHaveBeenCalledWith({ type: "full-reload" });
});

it.each(["GlyphManager", "GlyphCard"])(
  "compiles the development-only %s Vue template",
  (name) => {
    const source = readFileSync(resolve(`src/dev/${name}.vue`), "utf8");
    const { descriptor, errors } = parse(source);
    expect(errors).toEqual([]);
    const script = compileScript(descriptor, { id: name });
    const template = compileTemplate({
      source: descriptor.template!.content,
      filename: `${name}.vue`,
      id: name,
      compilerOptions: {
        bindingMetadata: script.bindings,
        expressionPlugins: ["typescript"],
      },
    });
    expect(template.errors).toEqual([]);
  },
);

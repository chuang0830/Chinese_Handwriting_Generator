import { afterEach, describe, expect, it } from "vitest";
import { parse, compileScript, compileTemplate } from "vue/compiler-sfc";
import {
  mkdtempSync,
  rmSync,
  readdirSync,
  readFileSync,
  existsSync,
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

it("ships authenticated tools but excludes server secrets and local glyph assets", () => {
  const outDir = directory();
  const result = spawnSync(
    process.execPath,
    [resolve("node_modules/vite/bin/vite.js"), "build", "--outDir", outDir],
    {
      encoding: "utf8",
      env: {
        ...process.env,
        NODE_ENV: "production",
        R2_ACCESS_KEY_ID: "R2_PRIVATE_ACCESS_BUILD_SENTINEL",
        R2_SECRET_ACCESS_KEY: "R2_PRIVATE_SECRET_BUILD_SENTINEL",
        ADMIN_PASSWORD_HASH: "ADMIN_HASH_BUILD_SENTINEL",
        ADMIN_SESSION_SECRET: "ADMIN_SECRET_BUILD_SENTINEL",
        AZURE_TRANSLATOR_KEY: "AZURE_KEY_BUILD_SENTINEL",
      },
    },
  );
  expect(result.status, result.stderr).toBe(0);
  expect(existsSync(join(outDir, "glyphs"))).toBe(false);
  const assets = readdirSync(join(outDir, "assets"));
  const contents = assets
    .map((file) => readFileSync(join(outDir, "assets", file), "utf8"))
    .join("\n");
  expect(contents.includes("glyph-manager:rescan")).toBe(false);
  expect(contents).toContain("字庫管理");
  for (const marker of [
    "@aws-sdk",
    "ADMIN_HASH_BUILD_SENTINEL",
    "ADMIN_SECRET_BUILD_SENTINEL",
    "AZURE_KEY_BUILD_SENTINEL",
    "AZURE_TRANSLATOR_KEY",
    "ADMIN_PASSWORD_HASH",
    "ADMIN_SESSION_SECRET",
    "pngjs",
    "R2_ACCESS_KEY_ID",
    "R2_SECRET_ACCESS_KEY",
    "R2_PRIVATE_ACCESS_BUILD_SENTINEL",
    "R2_PRIVATE_SECRET_BUILD_SENTINEL",
  ])
    expect(contents).not.toContain(marker);
  expect(assets.some((file) => /UploadAnalyze/.test(file))).toBe(true);
  expect(assets.some((file) => /AdminTools/.test(file))).toBe(true);
  expect(contents.includes(".glyph-manager")).toBe(true);
  expect(assets.some((file) => /GlyphManager/.test(file))).toBe(true);
}, 20000);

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

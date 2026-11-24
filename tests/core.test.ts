import { describe, expect, it } from "vitest";
import { missingGlyphs } from "../src/utils/glyph";
import { toUnicodeFilename } from "../src/dev/upload-analyze/unicodeNaming";
import { filterPhrases, phrases } from "../src/data/phrases";
import { calculateLayout, validateSettings } from "../src/utils/layout";
import { defaultSettings } from "../src/types/handwriting";
import { downloadFilename } from "../src/utils/download";
describe("Unicode glyph library", () => {
  it("uses uppercase code points, including supplementary characters", () => {
    expect(toUnicodeFilename("愛")).toBe("611B.png");
    expect(toUnicodeFilename("𠀀")).toBe("20000.png");
  });
  it.each(["", "我愛", "\uD800"])("rejects invalid character %s", (char) =>
    expect(() => toUnicodeFilename(char)).toThrow(),
  );
  it("detects unique missing glyphs without whitespace", () =>
    expect(missingGlyphs("我 愛你你\n𠀀", new Set(["我", "愛"]))).toEqual([
      "你",
      "𠀀",
    ]));
});
describe("curated phrases", () => {
  it("has 20 unique, complete records in four balanced categories", () => {
    expect(phrases).toHaveLength(20);
    expect(new Set(phrases.map((p) => p.id)).size).toBe(20);
    for (const category of ["love", "friendship", "wishes", "life"] as const) {
      const filtered = filterPhrases(category);
      expect(filtered).toHaveLength(5);
      expect(
        filtered.every(
          (p) => p.category === category && p.chinese && p.english,
        ),
      ).toBe(true);
    }
  });
});
describe("layout and validation", () => {
  it("positions horizontal glyphs with padding and spacing", () => {
    const l = calculateLayout("我愛你", defaultSettings);
    expect(l.width).toBe(640);
    expect(l.height).toBe(288);
    expect(l.positions.map((p) => [p.x, p.y])).toEqual([
      [64, 64],
      [240, 64],
      [416, 64],
    ]);
  });
  it("positions vertical glyphs and exchanges dimensions", () => {
    const l = calculateLayout("我愛你", {
      ...defaultSettings,
      orientation: "vertical",
    });
    expect([l.width, l.height]).toEqual([288, 640]);
    expect(l.positions.map((p) => [p.x, p.y])).toEqual([
      [64, 64],
      [64, 240],
      [64, 416],
    ]);
  });
  it("supports whitespace, CRLF, and right-to-left vertical columns", () => {
    const l = calculateLayout("我 愛\r\n你", {
      ...defaultSettings,
      orientation: "vertical",
    });
    expect(l.positions).toHaveLength(4);
    expect(l.positions[0]!.x).toBeGreaterThan(l.positions[3]!.x);
    expect(l.positions[1]!.char).toBe(" ");
  });
  it("treats supplementary code points as a single glyph", () =>
    expect(calculateLayout("𠀀", defaultSettings).positions).toHaveLength(1));
  it.each([
    { fontSize: NaN },
    { fontSize: 0 },
    { fontSize: 321 },
    { letterSpacing: -1 },
    { letterSpacing: Infinity },
    { color: "red" },
    { backgroundColor: "invalid" },
    { orientation: "diagonal" },
  ])("rejects invalid settings %o", (patch) =>
    expect(() =>
      validateSettings({
        ...defaultSettings,
        ...patch,
      } as typeof defaultSettings),
    ).toThrow(),
  );
  it("accepts transparent and solid backgrounds", () => {
    expect(() => validateSettings(defaultSettings)).not.toThrow();
    expect(() =>
      validateSettings({ ...defaultSettings, backgroundColor: "#ffffff" }),
    ).not.toThrow();
  });
  it.each(["", "  \n", "我".repeat(101)])("rejects invalid phrase", (text) =>
    expect(() => calculateLayout(text, defaultSettings)).toThrow(),
  );
});
it("produces safe, meaningful PNG filenames", () => {
  expect(downloadFilename("love-001")).toBe("chinese-handwriting-love-001.png");
  expect(downloadFilename("../x")).toBe("chinese-handwriting----x.png");
});

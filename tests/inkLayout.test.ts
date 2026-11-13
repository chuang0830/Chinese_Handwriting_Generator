import { describe, expect, it } from "vitest";
import { calculateInkLayout } from "../src/utils/inkLayout";
import {
  ARTWORK_SIZE,
  defaultSettings,
  type Glyph,
} from "../src/types/handwriting";
const text = "你對我很重要";
const glyphs = new Map(
  Array.from(text).map(
    (char) =>
      [
        char,
        {
          image: { naturalWidth: 512, naturalHeight: 640 } as HTMLImageElement,
          bounds: { x: 128, y: 240, width: 256, height: 160 },
        },
      ] as const,
  ),
);

describe("visible-ink layout", () => {
  it("preserves the full requested gap for six vertical glyphs when the ink fits", () => {
    const layout = calculateInkLayout(
      text,
      { ...defaultSettings, orientation: "vertical" },
      glyphs,
    );
    // At 160px, 160 source pixels of ink occupy 40 logical pixels.
    // Six glyphs plus five 16px gaps occupy 320px, fitting inside 352px.
    expect(layout.positions).toHaveLength(6);
    expect(layout.fontSize).toBe(160);
    for (let i = 1; i < layout.positions.length; i++)
      expect(
        layout.positions[i]!.y - layout.positions[i - 1]!.y - 40,
      ).toBeCloseTo(16);
    expect(layout.positions[0]!.y + 60).toBeCloseTo(20);
    expect(layout.positions[5]!.y + 60 + 40).toBeCloseTo(340);
  });
  it.each(["horizontal", "vertical"] as const)(
    "applies spacing without reserving unused slider headroom in %s",
    (orientation) => {
      const a = calculateInkLayout(
        "你我",
        { ...defaultSettings, orientation, letterSpacing: 0 },
        glyphs,
      );
      const b = calculateInkLayout(
        "你我",
        { ...defaultSettings, orientation, letterSpacing: 32 },
        glyphs,
      );
      const axis = orientation === "vertical" ? "y" : "x";
      expect(
        b.positions[1]![axis] -
          b.positions[0]![axis] -
          (a.positions[1]![axis] - a.positions[0]![axis]),
      ).toBeCloseTo(32);
    },
  );
  it.each(["horizontal", "vertical"] as const)(
    "respects visible ink bounds when %s glyphs must overlap",
    (orientation) => {
      const full = new Map(
        Array.from(text).map(
          (char) =>
            [
              char,
              {
                image: {
                  naturalWidth: 512,
                  naturalHeight: 640,
                } as HTMLImageElement,
                bounds: { x: 0, y: 0, width: 512, height: 640 },
              },
            ] as const,
        ),
      );
      const layout = calculateInkLayout(
        text,
        { ...defaultSettings, orientation, fontSize: 320 },
        full,
      );
      for (const p of layout.positions) {
        expect(p.x + 32).toBeGreaterThanOrEqual(-1e-8);
        expect(p.y).toBeGreaterThanOrEqual(-1e-8);
        expect(p.x + 32 + 256).toBeLessThanOrEqual(ARTWORK_SIZE.width + 1e-8);
        expect(p.y + 320).toBeLessThanOrEqual(ARTWORK_SIZE.height + 1e-8);
      }
    },
  );
  it("supports mixed extents, whitespace, newlines and right-to-left columns", () => {
    const mixed = new Map<string, Glyph>(glyphs);
    mixed.set("我", {
      image: { naturalWidth: 512, naturalHeight: 640 } as HTMLImageElement,
      bounds: { x: 0, y: 0, width: 512, height: 640 },
    });
    const result = calculateInkLayout(
      "你 我\n對很重要",
      { ...defaultSettings, orientation: "vertical", fontSize: 320 },
      mixed,
    );
    expect(result.positions).toHaveLength(7);
    for (const position of result.positions)
      expect(Number.isFinite(position.x) && Number.isFinite(position.y)).toBe(
        true,
      );
    expect(result.positions[0]!.x).toBeGreaterThan(result.positions[3]!.x);
  });
});

it("uses only 4px of safety margin when a crowded vertical composition fills the canvas", () => {
  const full = new Map(
    Array.from(text).map(
      (char) =>
        [
          char,
          {
            image: {
              naturalWidth: 512,
              naturalHeight: 640,
            } as HTMLImageElement,
            bounds: { x: 0, y: 0, width: 512, height: 640 },
          },
        ] as const,
    ),
  );
  const layout = calculateInkLayout(
    text,
    { ...defaultSettings, orientation: "vertical", fontSize: 320 },
    full,
  );
  expect(Math.min(...layout.positions.map((p) => p.y))).toBeCloseTo(4);
  expect(
    Math.max(...layout.positions.map((p) => p.y + layout.fontSize)),
  ).toBeCloseTo(356);
});

it("uses the entire horizontal canvas before overlapping visible ink", () => {
  const padded = new Map(
    Array.from(text).map(
      (char) =>
        [
          char,
          {
            image: {
              naturalWidth: 512,
              naturalHeight: 640,
            } as HTMLImageElement,
            bounds: { x: 128, y: 240, width: 256, height: 160 },
          },
        ] as const,
    ),
  );
  for (const fontSize of [160, 200, 208, 320]) {
    const layout = calculateInkLayout(
      text,
      { ...defaultSettings, fontSize },
      padded,
    );
    const inkWidth = (fontSize * 256) / 640;
    const inkOffset = fontSize * 0.3;
    const spans = layout.positions.map((p) => ({
      left: p.x + inkOffset,
      right: p.x + inkOffset + inkWidth,
    }));
    for (const span of spans) {
      expect(span.left).toBeGreaterThanOrEqual(-1e-8);
      expect(span.right).toBeLessThanOrEqual(480 + 1e-8);
    }
    if (inkWidth * spans.length <= 480) {
      for (let i = 1; i < spans.length; i++)
        expect(spans[i]!.left - spans[i - 1]!.right).toBeGreaterThanOrEqual(
          -1e-8,
        );
    } else {
      expect(spans[0]!.left).toBeCloseTo(0);
      expect(spans.at(-1)!.right).toBeCloseTo(480);
      expect(spans[1]!.left).toBeLessThan(spans[0]!.right);
    }
  }
});

it("allows transparent PNG padding to overhang without moving the visible ink inward", () => {
  const layout = calculateInkLayout(
    text,
    { ...defaultSettings, fontSize: 320 },
    glyphs,
  );
  const first = layout.positions[0]!;
  const last = layout.positions.at(-1)!;
  // PNG starts 64px before the visible ink after scaling the source by 0.5.
  expect(first.x + 32).toBeCloseTo(-64);
  expect(last.x + 32 + 256).toBeCloseTo(544);
  expect(first.x + 96).toBeCloseTo(0);
  expect(last.x + 96 + 128).toBeCloseTo(480);
});

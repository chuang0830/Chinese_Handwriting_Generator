import { describe, expect, it } from "vitest";
import { createSSRApp } from "vue";
import { renderToString } from "vue/server-renderer";
import HandwritingPreview from "../src/components/HandwritingPreview.vue";
import { calculateLayout } from "../src/utils/layout";
import {
  defaultSettings,
  RENDER_SCALE,
  ARTWORK_SIZE,
} from "../src/types/handwriting";
import { phrases } from "../src/data/phrases";

describe("Character size preview", () => {
  it.each(["horizontal", "vertical"] as const)(
    "keeps the canvas fixed and scroll-free when character size changes in %s orientation",
    async (orientation) => {
      const render = async (fontSize: number) => {
        const layout = calculateLayout(
          "我愛你",
          {
            ...defaultSettings,
            fontSize,
            orientation,
          },
          ARTWORK_SIZE,
        );
        const canvas = {
          width: layout.width * RENDER_SCALE,
          height: layout.height * RENDER_SCALE,
        } as HTMLCanvasElement;
        const html = await renderToString(
          createSSRApp(HandwritingPreview, {
            result: { canvas, width: canvas.width, height: canvas.height },
            phrase: phrases[0]!,
            loading: false,
            error: "",
            missing: [],
          }),
        );
        return { html, layout, canvas };
      };
      const small = await render(80);
      const large = await render(160);
      for (const preview of [small, large]) {
        expect(preview.html).toContain(
          `--artwork-width:${preview.layout.width}px`,
        );
        expect(preview.html).toContain(
          `--artwork-height:${preview.layout.height}px`,
        );
        expect(preview.html).not.toContain("Scroll to");
        expect(preview.canvas.width).toBe(preview.layout.width * RENDER_SCALE);
      }
      expect(large.layout.width).toBe(small.layout.width);
      expect(large.layout.height).toBe(small.layout.height);
      expect(large.layout.fontSize).toBe(small.layout.fontSize * 2);
    },
  );
});

it.each(["horizontal", "vertical"] as const)(
  "overlaps oversized %s lines while keeping every glyph inside the canvas",
  (orientation) => {
    const small = calculateLayout(
      "我愛你",
      { ...defaultSettings, fontSize: 80, orientation },
      ARTWORK_SIZE,
    );
    const large = calculateLayout(
      "我愛你",
      { ...defaultSettings, fontSize: 320, orientation },
      ARTWORK_SIZE,
    );
    expect(large.fontSize).toBe(320);
    const axis = orientation === "horizontal" ? "x" : "y";
    expect(large.positions[1]![axis] - large.positions[0]![axis]).toBeLessThan(
      large.fontSize,
    );
    expect(large.fontSize).toBeGreaterThan(small.fontSize);
    for (const p of large.positions) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.x + large.fontSize).toBeLessThanOrEqual(ARTWORK_SIZE.width);
      expect(p.y + large.fontSize).toBeLessThanOrEqual(ARTWORK_SIZE.height);
    }
  },
);

it("keeps multiline and single-glyph compositions inside small canvases", () => {
  for (const text of ["我", "我愛你\n天天開心\n生日快樂"])
    for (const orientation of ["horizontal", "vertical"] as const) {
      const layout = calculateLayout(
        text,
        { ...defaultSettings, fontSize: 320, orientation },
        { width: 180, height: 220 },
      );
      for (const p of layout.positions) {
        expect(p.x).toBeGreaterThanOrEqual(0);
        expect(p.y).toBeGreaterThanOrEqual(0);
        expect(p.x + layout.fontSize).toBeLessThanOrEqual(180);
        expect(p.y + layout.fontSize).toBeLessThanOrEqual(220);
      }
    }
});

it.each(["horizontal", "vertical"] as const)(
  "keeps Letter spacing responsive in crowded %s layouts without changing character size",
  (orientation) => {
    const axis = orientation === "horizontal" ? "x" : "y";
    for (const [text, fontSize] of [
      ["我愛你", 160],
      ["謝謝你的陪伴", 320],
    ] as const) {
      let previousStep = -1;
      for (const letterSpacing of [0, 16, 40, 80]) {
        const layout = calculateLayout(
          text,
          { ...defaultSettings, fontSize, letterSpacing, orientation },
          ARTWORK_SIZE,
        );
        const step = layout.positions[1]![axis] - layout.positions[0]![axis];
        expect(step).toBeGreaterThan(previousStep);
        expect(layout.fontSize).toBe(fontSize);
        for (const p of layout.positions) {
          expect(p.x).toBeGreaterThanOrEqual(0);
          expect(p.y).toBeGreaterThanOrEqual(0);
          expect(p.x + fontSize).toBeLessThanOrEqual(ARTWORK_SIZE.width);
          expect(p.y + fontSize).toBeLessThanOrEqual(ARTWORK_SIZE.height);
        }
        previousStep = step;
      }
    }
  },
);

it("uses the requested pixel spacing unchanged when the full spacing range fits", () => {
  for (const letterSpacing of [0, 16, 40, 80]) {
    const layout = calculateLayout(
      "我愛",
      { ...defaultSettings, fontSize: 80, letterSpacing },
      ARTWORK_SIZE,
    );
    expect(layout.positions[1]!.x - layout.positions[0]!.x).toBe(
      80 + letterSpacing,
    );
  }
});

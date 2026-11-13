import {
  ARTWORK_SIZE,
  ARTWORK_PADDING,
  ARTWORK_HORIZONTAL_PADDING,
  type Glyph,
  type RenderSettings,
} from "../types/handwriting";
import { calculateLayout } from "./layout";

// Pack visible ink, allowing transparent image canvases to overlap freely.
function pack(sizes: number[], gap: number, available: number) {
  const inkSize = sizes.reduce((sum, size) => sum + size, 0);
  const actualGap =
    sizes.length > 1 && inkSize <= available
      ? Math.min(gap, (available - inkSize) / (sizes.length - 1))
      : gap;
  let cursor = 0;
  const offsets = sizes.map((size) => {
    const offset = cursor;
    cursor += size + actualGap;
    return offset;
  });
  const compression = sizes.reduce((factor, size, index) => {
    const offset = offsets[index]!;
    return offset > 0
      ? Math.min(factor, Math.max(0, (available - size) / offset))
      : factor;
  }, 1);
  const fitted = offsets.map((offset) => offset * compression);
  return {
    offsets: fitted,
    extent: Math.max(0, ...sizes.map((size, index) => fitted[index]! + size)),
  };
}

export function calculateInkLayout(
  text: string,
  settings: RenderSettings,
  glyphs: ReadonlyMap<string, Glyph>,
  canvasSize: { width: number; height: number } = ARTWORK_SIZE,
) {
  const base = calculateLayout(text, settings, canvasSize);
  const { width, height, fontSize } = base;
  const vertical = settings.orientation === "vertical";
  const padding = Math.min(ARTWORK_PADDING, width / 10, height / 10);
  const alongPadding = vertical ? padding : ARTWORK_HORIZONTAL_PADDING;
  const crossPadding = vertical ? ARTWORK_HORIZONTAL_PADDING : padding;
  const availableAlong = (vertical ? height : width) - alongPadding * 2;
  const availableAcross = (vertical ? width : height) - crossPadding * 2;
  const lines = text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) =>
      Array.from(line).map((char) => {
        const glyph = glyphs.get(char);
        if (!glyph)
          return {
            char,
            x: 0,
            y: 0,
            width: fontSize,
            height: fontSize,
          };
        const image = glyph.image;
        const factor =
          fontSize / Math.max(image.naturalWidth, image.naturalHeight);
        return {
          char,
          x:
            (fontSize - image.naturalWidth * factor) / 2 +
            glyph.bounds.x * factor,
          y:
            (fontSize - image.naturalHeight * factor) / 2 +
            glyph.bounds.y * factor,
          width: glyph.bounds.width * factor,
          height: glyph.bounds.height * factor,
        };
      }),
    );
  const crossSizes = lines.map((line) =>
    Math.max(0, ...line.map((ink) => (vertical ? ink.width : ink.height))),
  );
  const orderedCrossSizes = vertical ? [...crossSizes].reverse() : crossSizes;
  const columns = pack(orderedCrossSizes, fontSize * 0.25, availableAcross);
  return {
    width,
    height,
    fontSize,
    positions: lines.flatMap((line, row) => {
      const packed = pack(
        line.map((ink) => (vertical ? ink.height : ink.width)),
        settings.letterSpacing,
        availableAlong,
      );
      const alongStart = alongPadding + (availableAlong - packed.extent) / 2;
      const crossIndex = vertical ? lines.length - 1 - row : row;
      const crossStart =
        crossPadding +
        (availableAcross - columns.extent) / 2 +
        columns.offsets[crossIndex]!;
      return line.map((ink, index) => {
        const along =
          alongStart + packed.offsets[index]! - (vertical ? ink.y : ink.x);
        const across =
          crossStart +
          (crossSizes[row]! - (vertical ? ink.width : ink.height)) / 2 -
          (vertical ? ink.x : ink.y);
        // Transparent source padding may extend outside the final canvas.
        // Constraining the PNG rectangle here would push edge glyphs inward
        // and introduce overlaps even when their visible ink still fits.
        return {
          char: ink.char,
          x: vertical ? across : along,
          y: vertical ? along : across,
        };
      });
    }),
  };
}

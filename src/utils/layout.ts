import {
  ARTWORK_PADDING,
  MAX_LETTER_SPACING,
  type RenderSettings,
} from "../types/handwriting";
export function validateSettings(s: RenderSettings): void {
  if (
    !/^#[0-9a-f]{6}$/i.test(s.color) ||
    (s.backgroundColor !== null && !/^#[0-9a-f]{6}$/i.test(s.backgroundColor))
  )
    throw new Error("Please choose a valid color.");
  if (
    !Number.isFinite(s.fontSize) ||
    s.fontSize < 48 ||
    s.fontSize > 320 ||
    !Number.isFinite(s.letterSpacing) ||
    s.letterSpacing < 0 ||
    s.letterSpacing > MAX_LETTER_SPACING ||
    !["horizontal", "vertical"].includes(s.orientation)
  )
    throw new Error("Invalid artwork settings.");
}
export function calculateLayout(
  text: string,
  s: RenderSettings,
  canvasSize?: { width: number; height: number },
) {
  validateSettings(s);
  if (!text.trim() || Array.from(text).length > 100)
    throw new Error("Please select a valid phrase (up to 100 characters).");
  const lines = text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => Array.from(l));
  if (canvasSize) {
    const { width, height } = canvasSize;
    if (
      !Number.isFinite(width) ||
      !Number.isFinite(height) ||
      width < 1 ||
      height < 1
    )
      throw new Error("Invalid canvas dimensions.");
    const padding = Math.min(ARTWORK_PADDING, width / 10, height / 10);
    const fontSize = Math.min(
      s.fontSize,
      width - padding * 2,
      height - padding * 2,
    );
    const vertical = s.orientation === "vertical";
    const along = (vertical ? height : width) - padding * 2;
    const across = (vertical ? width : height) - padding * 2;
    const crossStep =
      lines.length > 1
        ? Math.min(fontSize * 1.25, (across - fontSize) / (lines.length - 1))
        : 0;
    const crossStart =
      ((vertical ? width : height) -
        (fontSize + crossStep * (lines.length - 1))) /
      2;
    return {
      width,
      height,
      fontSize,
      positions: lines.flatMap((line, row) => {
        // Reserve room for the full spacing control before compressing.
        // Clamping each requested step separately would make every value above
        // the fit limit identical, leaving the slider apparently unresponsive.
        const maxStep =
          line.length > 1 ? (along - fontSize) / (line.length - 1) : 0;
        const compression = Math.min(
          1,
          maxStep / (fontSize + MAX_LETTER_SPACING),
        );
        const step =
          line.length > 1 ? (fontSize + s.letterSpacing) * compression : 0;
        const start =
          ((vertical ? height : width) -
            (fontSize + step * Math.max(0, line.length - 1))) /
          2;
        return line.map((char, col) => ({
          char,
          x: vertical
            ? crossStart + (lines.length - 1 - row) * crossStep
            : start + col * step,
          y: vertical ? start + col * step : crossStart + row * crossStep,
        }));
      }),
    };
  }
  const count = Math.max(...lines.map((l) => l.length));
  const pad = s.fontSize * 0.4;
  const step = s.fontSize + s.letterSpacing;
  const cross = s.fontSize * 1.25;
  const vertical = s.orientation === "vertical";
  const along = count * s.fontSize + Math.max(0, count - 1) * s.letterSpacing;
  const across = (lines.length - 1) * cross + s.fontSize;
  const width = Math.ceil((vertical ? across : along) + pad * 2);
  const height = Math.ceil((vertical ? along : across) + pad * 2);
  return {
    width,
    height,
    fontSize: s.fontSize,
    positions: lines.flatMap((line, row) =>
      line.map((char, col) => ({
        char,
        x: pad + (vertical ? (lines.length - 1 - row) * cross : col * step),
        y: pad + (vertical ? col * step : row * cross),
      })),
    ),
  };
}

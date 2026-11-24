import type { CloudGlyph } from "../../shared/cloudGlyph";
import {
  RENDER_SCALE,
  ARTWORK_SIZE,
  type RenderResult,
  type RenderSettings,
} from "../types/handwriting";
import { calculateLayout } from "./layout";
import { calculateInkLayout } from "./inkLayout";
import { loadGlyph } from "./imageLoader";
export async function renderHandwriting(
  text: string,
  settings: RenderSettings,
  sources?: ReadonlyMap<string, CloudGlyph>,
): Promise<RenderResult> {
  const initialLayout = calculateLayout(text, settings, ARTWORK_SIZE);
  const unique = [
    ...new Set(
      initialLayout.positions
        .filter((p) => !/\s/u.test(p.char))
        .map((p) => p.char),
    ),
  ];
  const loaded = await Promise.all(
    unique.map(
      async (char) =>
        [char, await loadGlyph(char, sources?.get(char))] as const,
    ),
  );
  const glyphs = new Map(loaded);
  const layout = calculateInkLayout(text, settings, glyphs);
  const scale = RENDER_SCALE;
  const canvas = document.createElement("canvas");
  canvas.width = layout.width * scale;
  canvas.height = layout.height * scale;
  if (
    canvas.width > 16384 ||
    canvas.height > 16384 ||
    canvas.width * canvas.height > 32000000
  )
    throw new Error(
      "This artwork is too large. Please reduce its size or spacing.",
    );
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is unavailable in this browser.");
  ctx.scale(scale, scale);
  if (settings.backgroundColor) {
    ctx.fillStyle = settings.backgroundColor;
    ctx.fillRect(0, 0, layout.width, layout.height);
  }
  const fontSize = layout.fontSize;
  const tile = document.createElement("canvas");
  tile.width = tile.height = fontSize * scale;
  const ink = tile.getContext("2d");
  if (!ink) throw new Error("Unable to prepare handwriting.");
  for (const p of layout.positions) {
    const glyph = glyphs.get(p.char);
    if (!glyph) continue;
    // Preserve the complete source canvas and its transparent padding.
    // Equal source dimensions always use the same scale, independent of ink.
    const sourceX = 0;
    const sourceY = 0;
    const width = glyph.image.naturalWidth;
    const height = glyph.image.naturalHeight;
    const factor = fontSize / Math.max(width, height);
    const w = width * factor,
      h = height * factor;
    ink.clearRect(0, 0, tile.width, tile.height);
    ink.globalCompositeOperation = "source-over";
    ink.drawImage(
      glyph.image,
      sourceX,
      sourceY,
      width,
      height,
      ((fontSize - w) * scale) / 2,
      ((fontSize - h) * scale) / 2,
      w * scale,
      h * scale,
    );
    ink.globalCompositeOperation = "source-in";
    ink.fillStyle = settings.color;
    ink.fillRect(0, 0, tile.width, tile.height);
    ctx.drawImage(tile, p.x, p.y, fontSize, fontSize);
  }
  return { canvas, width: canvas.width, height: canvas.height };
}

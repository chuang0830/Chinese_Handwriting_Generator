import type { Glyph } from "../types/handwriting";
import type { CloudGlyph } from "../../shared/cloudGlyph";
import {
  glyphImageUrl,
  resolveCloudGlyph,
} from "../services/cloudGlyphLibrary";
const cache = new Map<string, Promise<Glyph>>();
export function loadGlyph(char: string, source?: CloudGlyph): Promise<Glyph> {
  if (!source)
    return resolveCloudGlyph(char).then((glyph) => loadGlyph(char, glyph));
  if (source.character !== char)
    return Promise.reject(
      new Error(
        "The selected handwriting variant does not match its character.",
      ),
    );
  const path = glyphImageUrl(source);
  const cached = cache.get(path);
  if (cached) return cached;
  const pending = new Promise<Glyph>((resolve, reject) => {
    const image = new Image();
    const timer = setTimeout(() => {
      image.onload = null;
      image.onerror = null;
      reject(new Error(`Loading timed out for “${char}”. Please retry.`));
    }, 15000);
    image.onerror = () => {
      clearTimeout(timer);
      reject(
        new Error(`Could not load handwriting for “${char}”. Please retry.`),
      );
    };
    image.onload = () => {
      clearTimeout(timer);
      try {
        const canvas = document.createElement("canvas");
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        if (
          !canvas.width ||
          !canvas.height ||
          canvas.width > 4096 ||
          canvas.height > 4096 ||
          canvas.width * canvas.height > 4_000_000
        )
          throw new Error(`Invalid glyph dimensions for “${char}”.`);
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Canvas is unavailable in this browser.");
        ctx.drawImage(image, 0, 0);
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        let left = canvas.width,
          top = canvas.height,
          right = -1,
          bottom = -1;
        for (let y = 0; y < canvas.height; y++)
          for (let x = 0; x < canvas.width; x++) {
            if (pixels[(y * canvas.width + x) * 4 + 3]! > 0) {
              left = Math.min(left, x);
              top = Math.min(top, y);
              right = Math.max(right, x);
              bottom = Math.max(bottom, y);
            }
          }
        if (right < 0)
          throw new Error(`The handwriting image for “${char}” is empty.`);
        resolve({
          image,
          bounds: {
            x: left,
            y: top,
            width: right - left + 1,
            height: bottom - top + 1,
          },
        });
      } catch (error) {
        reject(
          error instanceof Error && error.name === "SecurityError"
            ? new Error(
                "Cannot read cloud handwriting pixels. Please check R2 CORS settings for this website.",
              )
            : error,
        );
      }
    };
    image.crossOrigin = "anonymous";
    image.src = path;
  });
  cache.set(path, pending);
  if (cache.size > 128) cache.delete(cache.keys().next().value!);
  void pending.catch(() => {
    if (cache.get(path) === pending) cache.delete(path);
  });
  return pending;
}

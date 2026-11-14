import { describeGlyph } from "../../utils/glyphInventory";
import type { ImportLayer, AnalyzedLayer } from "../../types/glyphImport";

export function validCharacter(value: string): boolean {
  return (
    Array.from(value.trim()).length === 1 &&
    /^[\p{Unified_Ideograph}〇]$/u.test(value.trim())
  );
}
export function toUnicodeFilename(value: string): string {
  if (!validCharacter(value)) throw new Error("請輸入一個有效中文字。");
  return describeGlyph(value.trim()).filename;
}
export function analyzeLayers(layers: readonly ImportLayer[]): AnalyzedLayer[] {
  const counts = new Map<string, number>();
  const result = [...layers]
    .sort((a, b) => a.order - b.order)
    .map((layer) => {
      const ready =
        !layer.excluded &&
        !layer.skipped &&
        !layer.error &&
        validCharacter(layer.character);
      let filename = "";
      if (ready) {
        const base = toUnicodeFilename(layer.character).slice(0, -4);
        const index = counts.get(base) ?? 0;
        counts.set(base, index + 1);
        filename = `${base}${index ? `_alt${index === 1 ? "" : index}` : ""}.png`;
      }
      const status: AnalyzedLayer["status"] =
        layer.excluded || layer.skipped
          ? "Skipped"
          : layer.error
            ? "Error"
            : ready
              ? "Ready"
              : "Needs Review";
      return { ...layer, ready, filename, status, duplicate: false };
    });
  return result.map((layer) => ({
    ...layer,
    duplicate:
      layer.ready &&
      (counts.get(toUnicodeFilename(layer.character).slice(0, -4)) ?? 0) > 1,
  }));
}

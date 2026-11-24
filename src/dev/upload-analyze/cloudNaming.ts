import type { CloudGlyph } from "../../../shared/cloudGlyph";
import { parseCloudGlyphKey } from "../../../shared/glyphFilename";
import type { AnalyzedLayer } from "../../types/glyphImport";
export interface CloudDraft {
  filename: string;
  overwrite: boolean;
}
export interface CloudTarget {
  id: number;
  filename: string;
  key: string;
  existing?: CloudGlyph;
  error?: string;
  overwrite: boolean;
  duplicate: boolean;
}
export function suggestCloudNames(
  layers: readonly AnalyzedLayer[],
  glyphs: readonly CloudGlyph[],
  previous: Readonly<Record<number, CloudDraft>> = {},
): Record<number, CloudDraft> {
  const used = new Set(glyphs.map((g) => g.filename));
  const drafts: Record<number, CloudDraft> = {};
  for (const layer of layers)
    if (previous[layer.id]) used.add(previous[layer.id]!.filename);
  for (const layer of layers) {
    if (!layer.ready) continue;
    if (previous[layer.id]) {
      drafts[layer.id] = previous[layer.id]!;
      continue;
    }
    const base = layer.character
      .trim()
      .codePointAt(0)!
      .toString(16)
      .toUpperCase();
    let index = 0,
      filename = `${base}.png`;
    while (used.has(filename)) {
      index++;
      filename = `${base}_alt${index === 1 ? "" : index}.png`;
    }
    used.add(filename);
    drafts[layer.id] = { filename, overwrite: false };
  }
  return drafts;
}
export function cloudTargets(
  layers: readonly AnalyzedLayer[],
  glyphs: readonly CloudGlyph[],
  drafts: Readonly<Record<number, CloudDraft>>,
): CloudTarget[] {
  const counts = new Map<string, number>();
  for (const layer of layers)
    if (layer.ready) {
      const name = drafts[layer.id]?.filename ?? "";
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  return layers.map((layer) => {
    const draft = drafts[layer.id] ?? { filename: "", overwrite: false };
    const parsed = parseCloudGlyphKey(draft.filename);
    const matches = glyphs.filter((g) => g.filename === draft.filename);
    const existing = matches[0];
    let error: string | undefined;
    if (layer.ready) {
      if (
        !parsed ||
        parsed.key !== parsed.filename ||
        parsed.character !== layer.character.trim()
      )
        error = "檔名須符合此中文字的 Unicode／alt 格式。";
      else if ((counts.get(draft.filename) ?? 0) > 1)
        error = "同批檔名重複，請改名或排除其中一張。";
      else if (matches.length > 1)
        error = "雲端存在多個同名路徑，請先在字庫管理確認。";
      else if (existing && (!draft.overwrite || !existing.etag))
        error = "同名檔案已存在，請確認覆蓋或改用 alt 檔名。";
    }
    return {
      id: layer.id,
      filename: draft.filename,
      key: existing?.key ?? draft.filename,
      existing,
      duplicate:
        glyphs.some((g) => g.character === layer.character.trim()) ||
        layers.filter(
          (l) => l.ready && l.character.trim() === layer.character.trim(),
        ).length > 1 ||
        (counts.get(draft.filename) ?? 0) > 1,
      error,
      overwrite: !!existing && draft.overwrite,
    };
  });
}

/** Cloud uploads are independent: unconfirmed layers do not block valid layers. */
export function cloudUploadCandidates(
  layers: readonly AnalyzedLayer[],
): AnalyzedLayer[] {
  return layers.filter(
    (layer) => layer.ready && !layer.excluded && !layer.skipped && !layer.error,
  );
}

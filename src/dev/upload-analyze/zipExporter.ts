import JSZip from "jszip";
import type { AnalyzedLayer } from "../../types/glyphImport";
export function exportCandidates(
  layers: readonly AnalyzedLayer[],
  mode: "selected" | "all",
): AnalyzedLayer[] {
  const candidates = layers.filter(
    (layer) =>
      !layer.excluded &&
      !layer.skipped &&
      !layer.error &&
      (mode === "all" || layer.selected),
  );
  const review = candidates.filter((layer) => !layer.ready);
  if (review.length) {
    const names = review
      .slice(0, 5)
      .map((layer) => `#${layer.order}「${layer.originalName || "未命名"}」`)
      .join("、");
    throw new Error(
      `請先修正待確認圖層的中文字，或明確排除該圖層：${names}${review.length > 5 ? `，另有 ${review.length - 5} 個` : ""}。`,
    );
  }
  if (!candidates.length) throw new Error("沒有可匯出的圖層。");
  return candidates;
}
function csvCell(value: string | number) {
  let text = String(value);
  if (/^[=+\-@\t\r]/u.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}
export function mappingCsv(
  layers: readonly AnalyzedLayer[],
  failures = new Map<number, string>(),
) {
  const rows = [
    [
      "Layer Order",
      "Original Layer Name",
      "Confirmed Character",
      "Output Filename",
      "Export Status",
    ],
    ...layers.map((layer) => [
      layer.order,
      layer.originalName,
      layer.character.trim(),
      layer.filename,
      failures.has(layer.id) ? `Error: ${failures.get(layer.id)}` : "Exported",
    ]),
  ];
  return "\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
}
export async function createZip(
  layers: readonly AnalyzedLayer[],
  getPng: (id: number) => Promise<Blob>,
) {
  const zip = new JSZip();
  const failures = new Map<number, string>();
  let bytes = 0,
    success = 0;
  for (const layer of layers) {
    if (!layer.ready || !layer.filename || zip.file(`glyphs/${layer.filename}`))
      throw new Error("匯出命名不合法或重複，請重新確認圖層。");
    try {
      const blob = await getPng(layer.id);
      bytes += blob.size;
      if (bytes > 128 * 1024 * 1024)
        throw new Error("匯出超過 128 MB，請分批選取。");
      zip.file(`glyphs/${layer.filename}`, await blob.arrayBuffer());
      success++;
    } catch (error) {
      if (bytes > 128 * 1024 * 1024) throw error;
      failures.set(
        layer.id,
        error instanceof Error ? error.message : "PNG 產生失敗",
      );
    }
  }
  if (!success) throw new Error("所有 PNG 產生失敗，請檢查 PSD 並重試。");
  zip.file("glyph_mapping.csv", mappingCsv(layers, failures));
  return {
    blob: await zip.generateAsync({ type: "blob", compression: "STORE" }),
    failures,
  };
}
export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

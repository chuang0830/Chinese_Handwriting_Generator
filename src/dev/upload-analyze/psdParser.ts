import { getLayerImageData, readPsd, type Layer, type PixelData } from "ag-psd";
import type { ImportLayer } from "../../types/glyphImport";
import { validCharacter } from "./unicodeNaming";

import { MAX_FILE_BYTES } from "./limits";
const MAX_PIXELS = 8_000_000;
export interface ParsedLayer {
  metadata: ImportLayer;
  source: Layer;
  opacity: number;
}
export function parseDocument(buffer: ArrayBuffer) {
  if (buffer.byteLength > MAX_FILE_BYTES)
    throw new Error("PSD 超過 64 MB，請拆分成較小的檔案。");
  if (buffer.byteLength < 26) throw new Error("PSD 檔案不完整。");
  const header = new DataView(buffer);
  if (header.getUint32(0) !== 0x38425053 || header.getUint16(4) !== 1)
    throw new Error("請選擇有效的 PSD 檔案（不支援 PSB）。");
  if (header.getUint16(22) !== 8 || header.getUint16(24) !== 3)
    throw new Error("請從 Sketchbook 匯出 8-bit RGB PSD。");
  const width = header.getUint32(18),
    height = header.getUint32(14);
  if (
    !width ||
    !height ||
    width * height > MAX_PIXELS ||
    Math.max(width, height) > 8192
  )
    throw new Error(
      "PSD 畫布過大，請使用八百萬像素以下、單邊不超過 8192 px 的畫布。",
    );
  const psd = readPsd(buffer, {
    useRawData: true,
    skipCompositeImageData: true,
    skipThumbnail: true,
    skipLinkedFilesData: true,
    imageResourcesWhitelist: [],
    totalMemoryLimit: 256 * 1024 * 1024,
  });
  return { width, height, layers: flattenLayers(psd.children ?? []) };
}
export function flattenLayers(
  children: Layer[],
  path: string[] = [],
  hidden = false,
  opacity = 1,
  result: ParsedLayer[] = [],
  ancestorError?: string,
): ParsedLayer[] {
  if (path.length > 32) throw new Error("群組超過 32 層，請先簡化 PSD。");
  for (const source of children) {
    if (result.length >= 1000)
      throw new Error("圖層超過 1000 個，請分批處理。");
    const name = source.name ?? "";
    const isHidden = hidden || !!source.hidden;
    const alpha = opacity * (source.opacity ?? 1);
    const group = source.children !== undefined;
    const background = /^(background|背景|背景圖層)$/iu.test(name.trim());
    const unsupported =
      source.mask ||
      source.realMask ||
      source.vectorMask ||
      source.effects ||
      source.clipping ||
      (source.blendMode &&
        source.blendMode !== "normal" &&
        source.blendMode !== "pass through");
    const inheritedError =
      ancestorError ||
      (group && unsupported
        ? "上層群組含遮色片、效果或特殊混合，請先在繪圖軟體中點陣化。"
        : undefined);
    const metadata: ImportLayer = {
      id: result.length,
      order: result.length + 1,
      originalName: name,
      character: name.trim(),
      groupPath: path.join(" / "),
      hidden: isHidden,
      left: source.left ?? 0,
      top: source.top ?? 0,
      width: (source.right ?? 0) - (source.left ?? 0),
      height: (source.bottom ?? 0) - (source.top ?? 0),
      selected: !group && !background && !isHidden && validCharacter(name),
      excluded: background,
      error: inheritedError,
      skipped: group ? "群組容器" : undefined,
    };
    result.push({ metadata, source, opacity: alpha });
    if (group)
      flattenLayers(
        source.children!,
        [...path, name],
        isHidden,
        alpha,
        result,
        inheritedError,
      );
  }
  return result;
}
export function decodeLayer(layer: ParsedLayer): PixelData | undefined {
  const { source, metadata } = layer;
  if (metadata.skipped) return;
  if (metadata.error) throw new Error(metadata.error);
  if (
    source.mask ||
    source.realMask ||
    source.vectorMask ||
    source.effects ||
    source.clipping ||
    (source.blendMode &&
      source.blendMode !== "normal" &&
      source.blendMode !== "pass through")
  )
    throw new Error(
      "圖層含遮色片、效果或特殊混合，請先在繪圖軟體中點陣化並移除效果。",
    );
  if (
    metadata.width * metadata.height > MAX_PIXELS ||
    metadata.width < 0 ||
    metadata.height < 0
  )
    throw new Error("圖層像素範圍過大或不合法，請縮小圖層。");
  const pixels = getLayerImageData(source);
  if (!pixels) return;
  if (
    !(pixels.data instanceof Uint8ClampedArray) &&
    !(pixels.data instanceof Uint8Array)
  )
    throw new Error("圖層不是 8-bit 像素，請重新匯出 RGB PSD。");
  return pixels;
}
export function isBlank(pixels: PixelData): boolean {
  for (let i = 3; i < pixels.data.length; i += 4)
    if (pixels.data[i]) return false;
  return true;
}
export function isWhiteBackground(
  pixels: PixelData,
  layer: ParsedLayer,
  width: number,
  height: number,
): boolean {
  if (
    layer.metadata.left !== 0 ||
    layer.metadata.top !== 0 ||
    pixels.width !== width ||
    pixels.height !== height
  )
    return false;
  for (let i = 0; i < pixels.data.length; i += 4)
    if (
      pixels.data[i] !== 255 ||
      pixels.data[i + 1] !== 255 ||
      pixels.data[i + 2] !== 255 ||
      pixels.data[i + 3] !== 255
    )
      return false;
  return true;
}

export function hasVisiblePixels(
  pixels: PixelData,
  layer: ParsedLayer,
  width: number,
  height: number,
): boolean {
  const x0 = Math.max(0, -layer.metadata.left),
    y0 = Math.max(0, -layer.metadata.top);
  const x1 = Math.min(pixels.width, width - layer.metadata.left),
    y1 = Math.min(pixels.height, height - layer.metadata.top);
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++)
      if (
        Math.round(
          pixels.data[(y * pixels.width + x) * 4 + 3]! * layer.opacity,
        ) > 0
      )
        return true;
  return false;
}

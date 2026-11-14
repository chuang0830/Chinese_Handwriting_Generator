import type { PixelData } from "ag-psd";
import type { ParsedLayer } from "./psdParser";
export function layerImageData(pixels: PixelData, opacity: number): ImageData {
  const data = new Uint8ClampedArray(pixels.data);
  if (opacity !== 1)
    for (let i = 3; i < data.length; i += 4)
      data[i] = Math.round(data[i]! * opacity);
  return new ImageData(data, pixels.width, pixels.height);
}
export function paintLayer(
  context: OffscreenCanvasRenderingContext2D,
  pixels: PixelData,
  layer: ParsedLayer,
) {
  context.putImageData(
    layerImageData(pixels, layer.opacity),
    layer.metadata.left,
    layer.metadata.top,
  );
}

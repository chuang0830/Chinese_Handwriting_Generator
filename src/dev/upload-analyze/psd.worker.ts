import { initializeCanvas } from "ag-psd";
import {
  decodeLayer,
  isBlank,
  hasVisiblePixels,
  isWhiteBackground,
  parseDocument,
  type ParsedLayer,
} from "./psdParser";
import { paintLayer } from "./layerExporter";
import type { WorkerReply } from "../../types/glyphImport";
initializeCanvas(
  () => {
    throw new Error("不支援需要重新合成的 PSD 圖層。");
  },
  (w, h) => new ImageData(w, h),
);
let document: ReturnType<typeof parseDocument> | undefined;
const send = (reply: WorkerReply) => self.postMessage(reply);
const message = (error: unknown) =>
  error instanceof Error ? error.message : "處理失敗，請重新匯出 PSD 後重試。";
function release(layer: ParsedLayer) {
  delete layer.source.imageData;
  delete layer.source.canvas;
}
self.onmessage = async (
  event: MessageEvent<
    | { type: "parse"; buffer: ArrayBuffer }
    | { type: "png"; id: number; requestId: number }
  >,
) => {
  const request = event.data;
  if (request.type === "parse") {
    try {
      document = parseDocument(request.buffer);
      for (const layer of document.layers) {
        let thumbnail: Blob | undefined;
        try {
          const pixels = decodeLayer(layer);
          if (
            !layer.metadata.skipped &&
            (!pixels ||
              !hasVisiblePixels(pixels, layer, document.width, document.height))
          ) {
            layer.metadata.skipped = "空白圖層";
            layer.metadata.selected = false;
          } else if (pixels) {
            if (
              isWhiteBackground(pixels, layer, document.width, document.height)
            ) {
              layer.metadata.excluded = true;
              layer.metadata.selected = false;
              layer.metadata.skipped = "白色背景";
            }
            // A layer-sized scratch is released immediately; only the small thumbnail survives.
            const scratch = new OffscreenCanvas(pixels.width, pixels.height);
            const context = scratch.getContext("2d")!;
            context.putImageData(
              new ImageData(
                new Uint8ClampedArray(pixels.data),
                pixels.width,
                pixels.height,
              ),
              0,
              0,
            );
            const scale = Math.min(
              160 / document.width,
              200 / document.height,
              1,
            );
            const preview = new OffscreenCanvas(
              Math.max(1, Math.round(document.width * scale)),
              Math.max(1, Math.round(document.height * scale)),
            );
            const previewContext = preview.getContext("2d")!;
            previewContext.globalAlpha = layer.opacity;
            previewContext.drawImage(
              scratch,
              layer.metadata.left * scale,
              layer.metadata.top * scale,
              pixels.width * scale,
              pixels.height * scale,
            );
            thumbnail = await preview.convertToBlob({ type: "image/png" });
            scratch.width = 0;
            preview.width = 0;
          }
        } catch (error) {
          layer.metadata.error = message(error);
          layer.metadata.selected = false;
        } finally {
          release(layer);
        }
        send({ type: "layer", layer: layer.metadata, thumbnail });
      }
      send({ type: "done", width: document.width, height: document.height });
    } catch (error) {
      document = undefined;
      send({ type: "error", message: message(error) });
    }
  } else {
    const layer = document?.layers.find(
      (item) => item.metadata.id === request.id,
    );
    try {
      if (!document || !layer || layer.metadata.error || layer.metadata.skipped)
        throw new Error("圖層無法匯出，請重新解析 PSD。");
      const pixels = decodeLayer(layer);
      if (!pixels || isBlank(pixels))
        throw new Error("此圖層沒有可匯出的像素。");
      const canvas = new OffscreenCanvas(document.width, document.height);
      paintLayer(canvas.getContext("2d")!, pixels, layer);
      const blob = await canvas.convertToBlob({ type: "image/png" });
      canvas.width = 0;
      send({ type: "png", requestId: request.requestId, blob });
    } catch (error) {
      send({
        type: "png",
        requestId: request.requestId,
        error: message(error),
      });
    } finally {
      if (layer) release(layer);
    }
  }
};

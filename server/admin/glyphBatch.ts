import type { ServerResponse } from "node:http";
import { parseCloudGlyphKey } from "../../shared/glyphFilename.js";
import type { GlyphBatchResult } from "../../shared/glyphBatch.js";
import { CloudStorageError, storageFailure } from "../errors.js";
import { requireAdmin } from "./auth.js";
import { decodeUpload } from "./png.js";
import { getGlyphWriter } from "./glyphWrites.js";
import type { WriteDependencies } from "./glyphHttp.js";
import {
  failure,
  json,
  readJson,
  requireMethod,
  type ApiRequest,
} from "./request.js";
const defaults: WriteDependencies = {
  authorize: (request, mutation) => requireAdmin(request, undefined, mutation),
  writer: getGlyphWriter,
};
// Bounded requests stay below the platform payload and function duration limits.
export const MAX_BATCH_BODY = 3 * 1024 * 1024;
export function createGlyphBatchHandler(deps: WriteDependencies = defaults) {
  return async (request: ApiRequest, response: ServerResponse) => {
    try {
      requireMethod(request, response, "POST");
      deps.authorize(request, true);
      const body = await readJson(request, MAX_BATCH_BODY);
      if (
        !Array.isArray(body.items) ||
        !body.items.length ||
        body.items.length > 2
      )
        throw new CloudStorageError(
          "INVALID_BATCH",
          "每次請提供 1–2 張 PNG，較多圖層請分批上傳。",
          400,
        );
      const seen = new Set<string>(),
        ids = new Set<number>();
      // Reject ambiguous batches before any writes (including root/glyphs aliases).
      for (const value of body.items) {
        if (!value || typeof value !== "object" || Array.isArray(value))
          throw new CloudStorageError(
            "INVALID_BATCH",
            "圖層資料格式不正確。",
            400,
          );
        const item = value as Record<string, unknown>;
        if (
          !Number.isSafeInteger(item.id) ||
          ids.has(item.id as number) ||
          typeof item.filename !== "string" ||
          seen.has(item.filename)
        )
          throw new CloudStorageError(
            "BATCH_CONFLICT",
            "同批圖層編號或檔名重複，請修正後再上傳。",
            400,
          );
        ids.add(item.id as number);
        seen.add(item.filename);
      }
      const results: GlyphBatchResult[] = [];
      const started = Date.now();
      for (const value of body.items) {
        const item = value as Record<string, unknown>;
        const result: GlyphBatchResult = {
          id: item.id as number,
          filename: item.filename as string,
          status: "failed",
        };
        try {
          if (Date.now() - started > 5000)
            throw new CloudStorageError(
              "BATCH_RETRY",
              "本批處理時間較長，此項尚未上傳，請重試。",
              503,
            );
          const parsed =
            typeof item.key === "string" ? parseCloudGlyphKey(item.key) : null;
          if (
            !parsed ||
            parsed.filename !== item.filename ||
            parsed.character !== item.character ||
            typeof item.character !== "string" ||
            !/^[\p{Unified_Ideograph}〇]$/u.test(item.character) ||
            typeof item.overwrite !== "boolean"
          )
            throw new CloudStorageError(
              "INVALID_FILENAME",
              "檔名須符合已確認的單一中文字及 Unicode／alt 格式。",
              400,
            );
          if (
            item.overwrite &&
            (typeof item.expectedEtag !== "string" ||
              !/^"[A-Za-z0-9-]{1,128}"$/.test(item.expectedEtag))
          )
            throw new CloudStorageError(
              "OVERWRITE_REQUIRED",
              "請重新比對雲端並確認覆蓋。",
              400,
            );
          const bytes = decodeUpload(item.pngBase64);
          const writer = deps.writer();
          try {
            await writer.put(
              parsed.key,
              bytes,
              item.overwrite ? (item.expectedEtag as string) : undefined,
            );
          } catch (error) {
            // A lost response may leave an already-saved PNG. Identical bytes make retry safe.
            if (
              error instanceof CloudStorageError &&
              error.code === "GLYPH_CONFLICT"
            ) {
              const existing = await writer.download(parsed.key);
              if (!Buffer.from(existing.bytes).equals(bytes)) throw error;
              await writer.reindex();
            } else throw error;
          }
          result.status = "success";
        } catch (error) {
          const controlled = storageFailure(error);
          if (controlled.code === "GLYPH_CHANGED_INDEX_PENDING")
            result.status = "success";
          result.code = controlled.code;
          result.message = controlled.message;
        }
        results.push(result);
      }
      json(response, 200, { results });
    } catch (error) {
      failure(response, error);
    }
  };
}

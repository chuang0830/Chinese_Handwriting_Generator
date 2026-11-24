import type { ServerResponse } from "node:http";
import { parseCloudGlyphKey } from "../../shared/glyphFilename.js";
import { CloudStorageError } from "../errors.js";
import { requireAdmin } from "./auth.js";
import { decodeUpload, MAX_PNG_BYTES } from "./png.js";
import { getGlyphWriter, type GlyphWriter } from "./glyphWrites.js";
import {
  json,
  failure,
  readJson,
  requireMethod,
  type ApiRequest,
} from "./request.js";
export interface WriteDependencies {
  authorize: (request: ApiRequest, mutation: boolean) => unknown;
  writer: () => GlyphWriter;
}
const defaults: WriteDependencies = {
  authorize: (request, mutation) => requireAdmin(request, undefined, mutation),
  writer: getGlyphWriter,
};
function key(value: unknown) {
  if (typeof value !== "string" || !parseCloudGlyphKey(value))
    throw new CloudStorageError(
      "INVALID_FILENAME",
      "請使用大寫 Unicode PNG 檔名，例如 611B.png、611B_alt.png。",
      400,
    );
  return value;
}
function etag(value: unknown) {
  if (typeof value !== "string" || !/^"[A-Za-z0-9-]{1,128}"$/.test(value))
    throw new CloudStorageError(
      "INVALID_ETAG",
      "請重新整理字庫後再操作。",
      400,
    );
  return value;
}
export function createGlyphWriteHandler(
  action: "upload" | "delete" | "download" | "reindex",
  deps: WriteDependencies = defaults,
) {
  return async (request: ApiRequest, response: ServerResponse) => {
    try {
      requireMethod(
        request,
        response,
        action === "upload" || action === "reindex"
          ? "POST"
          : action === "delete"
            ? "DELETE"
            : "GET",
      );
      deps.authorize(request, action !== "download");
      if (action === "reindex") {
        await deps.writer().reindex();
        json(response, 200, { refreshed: true });
        return;
      }
      if (action === "download") {
        const params = new URL(request.url ?? "/", "http://localhost")
          .searchParams;
        if (
          params.getAll("key").length !== 1 ||
          [...params.keys()].some((k) => k !== "key")
        )
          throw new CloudStorageError(
            "INVALID_QUERY",
            "請提供單一字圖 key。",
            400,
          );
        const objectKey = key(params.get("key"));
        const file = await deps.writer().download(objectKey);
        response.statusCode = 200;
        response.setHeader("Content-Type", file.contentType);
        response.setHeader("Cache-Control", "no-store");
        response.setHeader("X-Content-Type-Options", "nosniff");
        response.setHeader(
          "Content-Disposition",
          `attachment; filename="${objectKey.split("/").at(-1)}"`,
        );
        response.end(Buffer.from(file.bytes));
        return;
      }
      const body = await readJson(
        request,
        Math.ceil(MAX_PNG_BYTES / 3) * 4 + 4096,
      );
      const objectKey = key(body.key ?? body.filename);
      if (action === "delete") {
        let path: string;
        try {
          path = decodeURIComponent(
            new URL(request.url ?? "/", "http://localhost").pathname
              .split("/")
              .at(-1)!,
          );
        } catch {
          throw new CloudStorageError(
            "INVALID_FILENAME",
            "刪除路徑不正確。",
            400,
          );
        }
        if (path !== parseCloudGlyphKey(objectKey)!.filename)
          throw new CloudStorageError(
            "INVALID_FILENAME",
            "刪除路徑與字圖 key 不一致。",
            400,
          );
        await deps.writer().remove(objectKey, etag(body.expectedEtag));
        json(response, 200, { deleted: true, key: objectKey });
        return;
      }
      const parsed = parseCloudGlyphKey(objectKey)!;
      if (
        body.filename !== parsed.filename ||
        (body.overwrite !== undefined && typeof body.overwrite !== "boolean")
      )
        throw new CloudStorageError(
          "INVALID_FILENAME",
          "檔名與目標 key 不一致。",
          400,
        );
      const expected =
        body.overwrite === true ? etag(body.expectedEtag) : undefined;
      const bytes = decodeUpload(body.pngBase64);
      await deps.writer().put(objectKey, bytes, expected);
      json(response, body.overwrite === true ? 200 : 201, {
        saved: true,
        key: objectKey,
        character: parsed.character,
        filename: parsed.filename,
      });
    } catch (error) {
      failure(response, error);
    }
  };
}

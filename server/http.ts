import type { IncomingMessage, ServerResponse } from "node:http";
import type { ApiErrorBody } from "../shared/cloudGlyph.js";
import { CloudStorageError, storageFailure } from "./errors.js";
import {
  getCloudGlyphSnapshot,
  listCloudGlyphs,
  buildGlyphIndex,
} from "./glyphStorage.js";
import { getR2Runtime, checkR2Connection } from "./r2.js";

const MAX_RESPONSE_BYTES = 4_000_000;
export interface ApiDependencies {
  snapshot: typeof getCloudGlyphSnapshot;
  health: () => ReturnType<typeof checkR2Connection>;
}
const defaults: ApiDependencies = {
  snapshot: getCloudGlyphSnapshot,
  health: () => checkR2Connection(getR2Runtime().reader),
};
export function createGlyphHandler(
  kind: "list" | "index" | "health",
  dependencies: ApiDependencies = defaults,
) {
  return async function handler(
    request: IncomingMessage,
    response: ServerResponse,
  ) {
    response.setHeader("Content-Type", "application/json; charset=utf-8");
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
    const send = (status: number, payload: unknown) => {
      const body = JSON.stringify(payload);
      if (Buffer.byteLength(body, "utf8") > MAX_RESPONSE_BYTES)
        throw new CloudStorageError(
          "R2_RESPONSE_TOO_LARGE",
          "完整索引超過目前 API 回應上限，請管理者調整索引策略。",
          503,
        );
      response.statusCode = status;
      response.end(request.method === "HEAD" ? undefined : body);
    };
    try {
      if (request.method !== "GET" && request.method !== "HEAD") {
        response.setHeader("Allow", "GET, HEAD");
        throw new CloudStorageError(
          "METHOD_NOT_ALLOWED",
          "此端點只允許 GET 或 HEAD，不提供上傳、修改或刪除。",
          405,
        );
      }
      let url: URL;
      try {
        url = new URL(request.url ?? "/", "http://localhost");
      } catch {
        throw new CloudStorageError("INVALID_QUERY", "無法解析查詢網址。", 400);
      }
      if (kind === "list") {
        // Validate before touching storage, including on an unconfigured local machine.
        listCloudGlyphs(
          { glyphs: [], generatedAt: "", ignoredObjects: 0 },
          url.searchParams,
        );
        send(
          200,
          listCloudGlyphs(await dependencies.snapshot(), url.searchParams),
        );
      } else {
        if (url.search)
          throw new CloudStorageError(
            "INVALID_QUERY",
            "此端點不接受搜尋或分頁參數。",
            400,
          );
        send(
          200,
          kind === "index"
            ? buildGlyphIndex(await dependencies.snapshot())
            : await dependencies.health(),
        );
      }
    } catch (error) {
      const failure = storageFailure(error);
      const payload: ApiErrorBody = {
        error: { code: failure.code, message: failure.message },
      };
      send(failure.status, payload);
    }
  };
}

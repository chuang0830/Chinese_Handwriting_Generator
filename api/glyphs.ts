import { createGlyphHandler } from "../server/http.js";
import { createGlyphWriteHandler } from "../server/admin/glyphHttp.js";
import type { ApiRequest } from "../server/admin/request.js";
import type { ServerResponse } from "node:http";
import { createDemandHandler } from "../server/analytics/http.js";
const demandRecord = createDemandHandler("record"),
  demandList = createDemandHandler("list"),
  csv = createDemandHandler("csv");
const read = createGlyphHandler("list"),
  write = createGlyphWriteHandler("upload");
export default function handler(request: ApiRequest, response: ServerResponse) {
  const view = new URL(request.url ?? "/", "http://localhost").searchParams.get(
    "view",
  );
  if (view === "demand")
    return request.method === "POST"
      ? demandRecord(request, response)
      : demandList(request, response);
  if (view === "csv") return csv(request, response);
  return request.method === "POST"
    ? write(request, response)
    : read(request, response);
}

import { createGlyphHandler } from "../server/http.js";
import { createGlyphWriteHandler } from "../server/admin/glyphHttp.js";
import type { ApiRequest } from "../server/admin/request.js";
import type { ServerResponse } from "node:http";
const read = createGlyphHandler("list"),
  write = createGlyphWriteHandler("upload");
export default function handler(request: ApiRequest, response: ServerResponse) {
  return request.method === "POST"
    ? write(request, response)
    : read(request, response);
}

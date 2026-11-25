import type { IncomingMessage, ServerResponse } from "node:http";
import { CloudStorageError, storageFailure } from "../errors.js";
export type ApiRequest = IncomingMessage & { body?: unknown };
export function json(
  response: ServerResponse,
  status: number,
  payload: unknown,
) {
  response.statusCode = status;
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.end(JSON.stringify(payload));
}
export function failure(response: ServerResponse, error: unknown) {
  const e = storageFailure(error);
  if (e.status === 429) response.setHeader("Retry-After", "60");
  json(response, e.status, { error: { code: e.code, message: e.message } });
}
export async function readJson(
  request: ApiRequest,
  maxBytes = 16384,
): Promise<Record<string, unknown>> {
  if (
    !/^application\/json(?:\s*;|$)/i.test(request.headers["content-type"] ?? "")
  )
    throw new CloudStorageError(
      "INVALID_CONTENT_TYPE",
      "請使用 JSON 格式。",
      415,
    );
  let raw: unknown = request.body;
  if (raw === undefined) {
    raw = await new Promise<Buffer>((resolve, reject) => {
      const chunks: Buffer[] = [];
      let size = 0;
      const cleanup = () => {
        request.off("data", data);
        request.off("end", end);
        request.off("error", error);
        request.off("aborted", aborted);
      };
      const data = (chunk: Buffer | string) => {
        const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        size += bytes.length;
        if (size > maxBytes) {
          cleanup();
          request.resume();
          reject(
            new CloudStorageError(
              "BODY_TOO_LARGE",
              "檔案或請求內容過大。",
              413,
            ),
          );
        } else chunks.push(bytes);
      };
      const end = () => {
        cleanup();
        resolve(Buffer.concat(chunks));
      };
      const error = () => {
        cleanup();
        reject(
          new CloudStorageError("INVALID_BODY", "無法讀取請求內容。", 400),
        );
      };
      const aborted = () => error();
      request.on("data", data);
      request.on("end", end);
      request.on("error", error);
      request.on("aborted", aborted);
    });
  }
  try {
    if (Buffer.isBuffer(raw) || typeof raw === "string") {
      if (Buffer.byteLength(raw) > maxBytes)
        throw new CloudStorageError(
          "BODY_TOO_LARGE",
          "檔案或請求內容過大。",
          413,
        );
      raw = JSON.parse(raw.toString());
    }
    if (!raw || typeof raw !== "object" || Array.isArray(raw))
      throw new Error();
    if (Buffer.byteLength(JSON.stringify(raw)) > maxBytes)
      throw new CloudStorageError(
        "BODY_TOO_LARGE",
        "檔案或請求內容過大。",
        413,
      );
    return raw as Record<string, unknown>;
  } catch (error) {
    if (error instanceof CloudStorageError) throw error;
    throw new CloudStorageError("INVALID_BODY", "JSON 請求內容不正確。", 400);
  }
}
export function requireMethod(
  request: IncomingMessage,
  response: ServerResponse,
  method: string,
) {
  if (request.method !== method) {
    response.setHeader("Allow", method);
    throw new CloudStorageError(
      "METHOD_NOT_ALLOWED",
      `此端點只允許 ${method}。`,
      405,
    );
  }
}

import {
  PutObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
} from "@aws-sdk/client-s3";
import { MAX_DOWNLOAD_BYTES, readBoundedDownload } from "./boundedDownload.js";
import { randomUUID } from "node:crypto";
import { createR2Client, getR2Runtime, GLYPH_REVISION_KEY } from "../r2.js";
import { CloudStorageError, storageFailure } from "../errors.js";
import { invalidateGlyphSnapshot } from "../glyphStorage.js";
export interface GlyphWriter {
  reindex(): Promise<void>;
  put(key: string, bytes: Buffer, expectedEtag?: string): Promise<void>;
  remove(key: string, expectedEtag: string): Promise<void>;
  download(key: string): Promise<{ bytes: Uint8Array; contentType: string }>;
}
let writer: GlyphWriter | undefined;
export function getGlyphWriter(): GlyphWriter {
  if (writer) return writer;
  const { config } = getR2Runtime(),
    client = createR2Client(config);
  const send = async (command: PutObjectCommand | DeleteObjectCommand) => {
    try {
      await client.send(command, { abortSignal: AbortSignal.timeout(10000) });
    } catch (error) {
      if (
        error &&
        typeof error === "object" &&
        "name" in error &&
        error.name === "PreconditionFailed"
      )
        throw new CloudStorageError(
          "GLYPH_CONFLICT",
          "字圖已被其他操作更新，請重新整理後確認。",
          409,
        );
      throw storageFailure(error);
    }
  };
  const revision = async () => {
    invalidateGlyphSnapshot();
    try {
      await send(
        new PutObjectCommand({
          Bucket: config.bucket,
          Key: GLYPH_REVISION_KEY,
          Body: JSON.stringify({ revision: randomUUID() }),
          ContentType: "application/json",
          CacheControl: "no-store",
        }),
      );
    } catch {
      throw new CloudStorageError(
        "GLYPH_CHANGED_INDEX_PENDING",
        "字圖已更新，但索引同步失敗；請勿直接重複上傳，請重新整理確認並由管理者重試同步。",
        503,
      );
    }
  };
  writer = {
    reindex: revision,
    async put(key, bytes, expectedEtag) {
      await send(
        new PutObjectCommand({
          Bucket: config.bucket,
          Key: key,
          Body: bytes,
          ContentType: "image/png",
          CacheControl: "public, max-age=0, must-revalidate",
          ...(expectedEtag ? { IfMatch: expectedEtag } : { IfNoneMatch: "*" }),
        }),
      );
      await revision();
    },
    async remove(key, expectedEtag) {
      // R2 does not document an atomic conditional DeleteObject. Detect stale UI first.
      let current;
      try {
        current = await client.send(
          new HeadObjectCommand({ Bucket: config.bucket, Key: key }),
          { abortSignal: AbortSignal.timeout(10000) },
        );
      } catch (error) {
        if (
          error &&
          typeof error === "object" &&
          "$metadata" in error &&
          (error.$metadata as { httpStatusCode?: number }).httpStatusCode ===
            404
        )
          throw new CloudStorageError(
            "GLYPH_NOT_FOUND",
            "字圖已不存在，請重新整理。",
            404,
          );
        throw storageFailure(error);
      }
      if (current.ETag !== expectedEtag)
        throw new CloudStorageError(
          "GLYPH_CONFLICT",
          "字圖已被更新，請重新整理後確認刪除。",
          409,
        );
      await send(new DeleteObjectCommand({ Bucket: config.bucket, Key: key }));
      await revision();
    },
    async download(key) {
      try {
        const result = await client.send(
          new GetObjectCommand({ Bucket: config.bucket, Key: key }),
          { abortSignal: AbortSignal.timeout(10000) },
        );
        if (!result.Body || (result.ContentLength ?? 0) > MAX_DOWNLOAD_BYTES)
          throw new CloudStorageError(
            "INVALID_DOWNLOAD",
            "字圖內容為空或過大。",
            400,
          );
        return {
          bytes: await readBoundedDownload(
            result.Body as AsyncIterable<Uint8Array>,
          ),
          contentType: "image/png",
        };
      } catch (error) {
        throw storageFailure(error);
      }
    },
  };
  return writer;
}

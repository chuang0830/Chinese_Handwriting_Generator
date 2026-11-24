import {
  S3Client,
  ListObjectsV2Command,
  GetObjectCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import { readR2Config } from "../server/r2";
import { CloudStorageError, storageFailure } from "../server/errors";
import { publicGlyphUrl } from "../server/glyphStorage";
import type { MigrationStore } from "./glyphMigration";
async function safe<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    throw storageFailure(error);
  }
}
export function r2MigrationStore(): MigrationStore {
  const config = readR2Config();
  const client = new S3Client({
    region: "auto",
    endpoint: config.endpoint,
    forcePathStyle: true,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
    maxAttempts: 2,
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
  return {
    list: () =>
      safe(async () => {
        const keys: string[] = [];
        let token: string | undefined;
        const seen = new Set<string>();
        do {
          const page = await client.send(
            new ListObjectsV2Command({
              Bucket: config.bucket,
              ContinuationToken: token,
            }),
            { abortSignal: AbortSignal.timeout(15000) },
          );
          keys.push(
            ...(page.Contents ?? []).flatMap((o) => (o.Key ? [o.Key] : [])),
          );
          if (keys.length > 50000 || seen.size > 100)
            throw new CloudStorageError(
              "R2_LIBRARY_TOO_LARGE",
              "R2 遷移清單超過容量限制。",
              503,
            );
          if (!page.IsTruncated) break;
          token = page.NextContinuationToken;
          if (!token || seen.has(token))
            throw new CloudStorageError(
              "R2_LIST_INCOMPLETE",
              "R2 遷移清單分頁不完整。",
              502,
            );
          seen.add(token);
        } while (token);
        return keys;
      }),
    read: (key) =>
      safe(async () => {
        const result = await client.send(
          new GetObjectCommand({ Bucket: config.bucket, Key: key }),
          { abortSignal: AbortSignal.timeout(15000) },
        );
        if (!result.Body || (result.ContentLength ?? 0) > 16 * 1024 * 1024)
          throw new CloudStorageError(
            "R2_READ_INVALID",
            "R2 圖片內容為空或超過遷移的 16 MB 限制。",
            503,
          );
        return result.Body.transformToByteArray();
      }),
    write: (key, bytes) =>
      safe(async () => {
        try {
          await client.send(
            new PutObjectCommand({
              Bucket: config.bucket,
              Key: key,
              Body: bytes,
              ContentType: "image/png",
              IfNoneMatch: "*",
            }),
            { abortSignal: AbortSignal.timeout(15000) },
          );
        } catch (error) {
          if (
            error &&
            typeof error === "object" &&
            "name" in error &&
            error.name === "PreconditionFailed"
          )
            throw new CloudStorageError(
              "R2_WRITE_CONFLICT",
              "R2 同名物件已存在，未覆蓋。請重新執行遷移預檢。",
              409,
            );
          throw error;
        }
      }),
    readPublic: (key, origin) =>
      safe(async () => {
        const url = new URL(publicGlyphUrl(config.publicUrl, key));
        url.searchParams.set("migration", String(Date.now()));
        const response = await fetch(url, {
          headers: { Origin: origin },
          cache: "no-store",
          signal: AbortSignal.timeout(15000),
        });
        if (
          !response.ok ||
          Number(response.headers.get("content-length")) > 16 * 1024 * 1024
        )
          throw new CloudStorageError(
            "R2_PUBLIC_IMAGE_UNAVAILABLE",
            "公開 PNG 無法讀取或超過 16 MB，請檢查公開網址與設定。",
            503,
          );
        return {
          bytes: new Uint8Array(await response.arrayBuffer()),
          allowOrigin: response.headers.get("access-control-allow-origin"),
          contentType: response.headers.get("content-type"),
        };
      }),
  };
}

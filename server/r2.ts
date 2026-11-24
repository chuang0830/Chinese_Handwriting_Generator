import {
  S3Client,
  ListObjectsV2Command,
  HeadObjectCommand,
  type ListObjectsV2CommandOutput,
} from "@aws-sdk/client-s3";
import { CloudStorageError, storageFailure } from "./errors.js";

export const R2_ENV_NAMES = [
  "R2_ACCOUNT_ID",
  "R2_ACCESS_KEY_ID",
  "R2_SECRET_ACCESS_KEY",
  "R2_BUCKET_NAME",
  "R2_ENDPOINT",
  "R2_PUBLIC_URL",
] as const;
export interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  endpoint: string;
  publicUrl: string;
}
export function readR2Config(env: NodeJS.ProcessEnv = process.env): R2Config {
  for (const name of R2_ENV_NAMES)
    if (!env[name]?.trim())
      throw new CloudStorageError(
        "R2_CONFIG_MISSING",
        `伺服器尚未設定 ${name}。`,
        503,
      );
  const accountId = env.R2_ACCOUNT_ID!.trim();
  let endpoint: URL, publicUrl: URL;
  try {
    endpoint = new URL(env.R2_ENDPOINT!.trim());
    publicUrl = new URL(env.R2_PUBLIC_URL!.trim());
  } catch {
    throw new CloudStorageError(
      "R2_CONFIG_INVALID",
      "R2_ENDPOINT 或 R2_PUBLIC_URL 格式不正確。",
      503,
    );
  }
  if (!/^[a-f0-9]{32}$/i.test(accountId))
    throw new CloudStorageError(
      "R2_CONFIG_INVALID",
      "R2_ACCOUNT_ID 必須是 Cloudflare 的 32 位十六進位帳號 ID。",
      503,
    );
  if (endpoint.hostname.endsWith(".r2.dev"))
    throw new CloudStorageError(
      "R2_CONFIG_INVALID",
      "R2_ENDPOINT 填成了 r2.dev 公開圖片網址。請改用 https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com；公開圖片網址應填入 R2_PUBLIC_URL。",
      503,
    );
  // Only Cloudflare account S3 endpoints are accepted; credentials must never be sent elsewhere.
  if (
    endpoint.protocol !== "https:" ||
    !new RegExp(
      `^${accountId}\\.(?:(?:eu|fedramp)\\.)?r2\\.cloudflarestorage\\.com$`,
      "i",
    ).test(endpoint.hostname) ||
    endpoint.port ||
    endpoint.username ||
    endpoint.password ||
    endpoint.search ||
    endpoint.hash ||
    endpoint.pathname !== "/"
  )
    throw new CloudStorageError(
      "R2_CONFIG_INVALID",
      "R2_ENDPOINT 必須是此帳號的 Cloudflare R2 S3 API HTTPS 端點，不含儲存桶路徑。",
      503,
    );
  if (
    publicUrl.protocol !== "https:" ||
    publicUrl.username ||
    publicUrl.password ||
    publicUrl.search ||
    publicUrl.hash
  )
    throw new CloudStorageError(
      "R2_CONFIG_INVALID",
      "R2_PUBLIC_URL 必須是無帳密、查詢參數及片段的公開 HTTPS 網址。",
      503,
    );
  return {
    accountId,
    accessKeyId: env.R2_ACCESS_KEY_ID!.trim(),
    secretAccessKey: env.R2_SECRET_ACCESS_KEY!.trim(),
    bucket: env.R2_BUCKET_NAME!.trim(),
    endpoint: endpoint.origin,
    publicUrl: publicUrl.toString().replace(/\/$/, ""),
  };
}
export const GLYPH_REVISION_KEY = "_system/glyph-revision";
export interface R2Reader {
  revision?(): Promise<string>;
  list(
    continuationToken?: string,
    maxKeys?: number,
    signal?: AbortSignal,
  ): Promise<ListObjectsV2CommandOutput>;
}
export function createR2Client(config: R2Config): S3Client {
  return new S3Client({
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
}
export function createR2Reader(config: R2Config): R2Reader {
  const client = createR2Client(config);
  return {
    async revision() {
      try {
        const result = await client.send(
          new HeadObjectCommand({
            Bucket: config.bucket,
            Key: GLYPH_REVISION_KEY,
          }),
          { abortSignal: AbortSignal.timeout(5000) },
        );
        return result.ETag ?? result.LastModified?.toISOString() ?? "initial";
      } catch (error) {
        if (
          error &&
          typeof error === "object" &&
          "$metadata" in error &&
          (error.$metadata as { httpStatusCode?: number }).httpStatusCode ===
            404
        )
          return "initial";
        throw storageFailure(error);
      }
    },
    async list(continuationToken, maxKeys = 1000, signal) {
      try {
        return await client.send(
          new ListObjectsV2Command({
            Bucket: config.bucket,
            MaxKeys: maxKeys,
            ContinuationToken: continuationToken,
          }),
          { abortSignal: signal ?? AbortSignal.timeout(10000) },
        );
      } catch (error) {
        throw storageFailure(error);
      }
    },
  };
}
let runtime: { config: R2Config; reader: R2Reader } | undefined;
export function getR2Runtime() {
  // Lazy initialization: builds and unrelated pages don't require secrets.
  if (!runtime) {
    const config = readR2Config();
    runtime = { config, reader: createR2Reader(config) };
  }
  return runtime;
}
export async function checkR2Connection(reader: R2Reader) {
  try {
    await reader.list(undefined, 1, AbortSignal.timeout(10000));
    return {
      ok: true as const,
      service: "r2" as const,
      checkedAt: new Date().toISOString(),
    };
  } catch (error) {
    throw storageFailure(error);
  }
}

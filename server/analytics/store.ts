import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { createR2Client, readR2Config } from "../r2.js";
import { CloudStorageError } from "../errors.js";
import { demandCharacters } from "../../shared/glyphDemand.js";
export interface DemandState {
  version: 1;
  rows: Record<
    string,
    { count: number; missingCount: number; lastSeen: string }
  >;
  events: Record<string, number>;
}
export interface DemandStore {
  read(signal?: AbortSignal): Promise<{ state: DemandState; etag?: string }>;
  write(state: DemandState, etag?: string, signal?: AbortSignal): Promise<void>;
}
const MAX_BYTES = 6_000_000;
export const emptyDemand = (): DemandState => ({
  version: 1,
  rows: {},
  events: {},
});
function unavailable() {
  return new CloudStorageError(
    "ANALYTICS_UNAVAILABLE",
    "需求統計暫時無法使用，請確認私有 R2 統計儲存設定。",
    503,
  );
}
function status(error: unknown): number | undefined {
  return (error as { $metadata?: { httpStatusCode?: number } } | null)
    ?.$metadata?.httpStatusCode;
}
export function validateDemandState(value: unknown): DemandState {
  if (!value || typeof value !== "object") throw unavailable();
  const state = value as DemandState;
  if (
    state.version !== 1 ||
    !state.rows ||
    !state.events ||
    Array.isArray(state.rows) ||
    Array.isArray(state.events) ||
    typeof state.rows !== "object" ||
    typeof state.events !== "object"
  )
    throw unavailable();
  if (
    Object.keys(state.rows).length > 50000 ||
    Object.keys(state.events).length > 5000
  )
    throw unavailable();
  for (const [char, row] of Object.entries(state.rows)) {
    if (
      demandCharacters(char).length !== 1 ||
      Array.from(char).length !== 1 ||
      !row ||
      !Number.isSafeInteger(row.count) ||
      row.count < 1 ||
      !Number.isSafeInteger(row.missingCount) ||
      row.missingCount < 0 ||
      row.missingCount > row.count ||
      typeof row.lastSeen !== "string" ||
      !Number.isFinite(Date.parse(row.lastSeen))
    )
      throw unavailable();
  }
  for (const [id, time] of Object.entries(state.events))
    if (!/^[0-9a-f-]{36}$/.test(id) || !Number.isSafeInteger(time) || time < 0)
      throw unavailable();
  return state;
}
export function analyticsBucket(
  glyphBucket: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const bucket = env.R2_ANALYTICS_BUCKET_NAME?.trim();
  if (
    !bucket ||
    bucket === glyphBucket ||
    !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)
  )
    throw new CloudStorageError(
      "ANALYTICS_NOT_CONFIGURED",
      "請設定獨立私有 bucket 的 R2_ANALYTICS_BUCKET_NAME。",
      503,
    );
  return bucket;
}
let store: DemandStore | undefined;
export function getDemandStore(): DemandStore {
  if (store) return store;
  const config = readR2Config();
  const bucket = analyticsBucket(config.bucket);
  const client = createR2Client(config),
    Key = "demand/v1.json";
  store = {
    async read(signal = AbortSignal.timeout(10000)) {
      try {
        const result = await client.send(
          new GetObjectCommand({ Bucket: bucket, Key }),
          { abortSignal: signal },
        );
        if (
          !result.ETag ||
          !result.Body ||
          (result.ContentLength ?? 0) > MAX_BYTES
        )
          throw unavailable();
        const chunks: Uint8Array[] = [];
        let size = 0;
        for await (const chunk of result.Body as AsyncIterable<Uint8Array>) {
          size += chunk.byteLength;
          if (size > MAX_BYTES) throw unavailable();
          chunks.push(chunk);
        }
        return {
          state: validateDemandState(
            JSON.parse(Buffer.concat(chunks).toString("utf8")),
          ),
          etag: result.ETag,
        };
      } catch (error) {
        if (
          status(error) === 404 &&
          error instanceof Error &&
          ["NoSuchKey", "NotFound"].includes(error.name)
        )
          return { state: emptyDemand() };
        throw unavailable();
      }
    },
    async write(state, etag, signal = AbortSignal.timeout(10000)) {
      const body = JSON.stringify(state);
      if (Buffer.byteLength(body) > MAX_BYTES) throw unavailable();
      try {
        await client.send(
          new PutObjectCommand({
            Bucket: bucket,
            Key,
            Body: body,
            ContentType: "application/json",
            CacheControl: "no-store",
            ...(etag ? { IfMatch: etag } : { IfNoneMatch: "*" }),
          }),
          { abortSignal: signal },
        );
      } catch (error) {
        if (status(error) === 412 || status(error) === 409)
          throw new CloudStorageError(
            "ANALYTICS_CONFLICT",
            "統計更新衝突，請稍後重試。",
            409,
          );
        throw unavailable();
      }
    },
  };
  return store;
}
export async function recordDemand(
  store: DemandStore,
  eventId: string,
  chars: readonly string[],
  available: Set<string>,
  now = Date.now(),
) {
  const signal = AbortSignal.timeout(20000);
  for (let attempt = 0; attempt < 4; attempt++) {
    signal.throwIfAborted();
    const { state, etag } = await store.read(signal);
    if (state.events[eventId] !== undefined)
      return { recorded: true, duplicate: true };
    for (const [id, time] of Object.entries(state.events))
      if (time <= now - 3600000) delete state.events[id];
    if (Object.keys(state.events).length >= 5000)
      throw new CloudStorageError(
        "ANALYTICS_BUSY",
        "統計服務忙碌，請稍後重試。",
        429,
      );
    for (const char of new Set(chars)) {
      const old = state.rows[char];
      state.rows[char] = {
        count: (old?.count ?? 0) + 1,
        missingCount: (old?.missingCount ?? 0) + (available.has(char) ? 0 : 1),
        lastSeen: new Date(
          Math.max(now, old ? Date.parse(old.lastSeen) : now),
        ).toISOString(),
      };
    }
    state.events[eventId] = now;
    if (Object.keys(state.rows).length > 50000) throw unavailable();
    try {
      await store.write(state, etag, signal);
      return { recorded: true, duplicate: false };
    } catch (error) {
      if (
        !(error instanceof CloudStorageError) ||
        error.code !== "ANALYTICS_CONFLICT"
      )
        throw error;
    }
  }
  throw new CloudStorageError(
    "ANALYTICS_BUSY",
    "統計服務忙碌，請稍後重試。",
    429,
  );
}

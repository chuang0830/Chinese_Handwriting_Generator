import type {
  CloudGlyph,
  GlyphSnapshot,
  GlyphListResponse,
  GlyphIndexResponse,
} from "../shared/cloudGlyph.js";
import type { R2Reader } from "./r2.js";
import { CloudStorageError, storageFailure } from "./errors.js";
import { getR2Runtime, GLYPH_REVISION_KEY } from "./r2.js";

import { parseCloudGlyphKey } from "../shared/glyphFilename.js";
export { parseCloudGlyphKey } from "../shared/glyphFilename.js";
export function publicGlyphUrl(base: string, key: string): string {
  return `${base.replace(/\/$/, "")}/${key.split("/").map(encodeURIComponent).join("/")}`;
}
export async function scanCloudGlyphs(
  reader: R2Reader,
  publicUrl: string,
): Promise<GlyphSnapshot> {
  const glyphs: CloudGlyph[] = [];
  const keys = new Set<string>(),
    tokens = new Set<string>();
  const signal = AbortSignal.timeout(20000);
  let token: string | undefined,
    ignoredObjects = 0,
    objects = 0;
  try {
    do {
      if (signal.aborted)
        throw new CloudStorageError(
          "R2_TIMEOUT",
          "R2 字庫清單讀取逾時，請稍後重試。",
          504,
        );
      const page = await reader.list(token, 1000, signal);
      for (const item of page.Contents ?? []) {
        if (item.Key === GLYPH_REVISION_KEY) continue;
        if (++objects > 50000)
          throw new CloudStorageError(
            "R2_LIBRARY_TOO_LARGE",
            "字庫超過目前 50,000 個物件的索引上限，請管理者調整索引策略。",
            503,
          );
        if (!item.Key || keys.has(item.Key)) continue;
        keys.add(item.Key);
        const parsed = parseCloudGlyphKey(item.Key);
        if (
          !parsed ||
          item.Size === undefined ||
          !Number.isFinite(item.Size) ||
          item.Size <= 0
        ) {
          ignoredObjects++;
          continue;
        }
        glyphs.push({
          ...parsed,
          url: publicGlyphUrl(publicUrl, item.Key),
          size: item.Size,
          lastModified: item.LastModified?.toISOString() ?? null,
          etag: item.ETag ?? null,
        });
      }
      if (!page.IsTruncated) break;
      token = page.NextContinuationToken;
      if (!token || tokens.has(token))
        throw new CloudStorageError(
          "R2_LIST_INCOMPLETE",
          "R2 分頁回應不完整，請稍後重試。",
          502,
        );
      tokens.add(token);
      // Some S3 responses may contain no objects; bound page count independently of object count.
      if (tokens.size > 100)
        throw new CloudStorageError(
          "R2_LIBRARY_TOO_LARGE",
          "R2 清單頁數超過索引上限。",
          503,
        );
    } while (token);
  } catch (error) {
    throw storageFailure(error);
  }
  glyphs.sort(
    (a, b) =>
      a.character.codePointAt(0)! - b.character.codePointAt(0)! ||
      a.variant - b.variant ||
      (a.key < b.key ? -1 : a.key > b.key ? 1 : 0),
  );
  return { glyphs, ignoredObjects, generatedAt: new Date().toISOString() };
}
export function createGlyphRepository(
  load: () => Promise<GlyphSnapshot>,
  now: () => number = Date.now,
  ttl = 60000,
) {
  let cached: GlyphSnapshot | undefined,
    expiresAt = 0,
    inflight: Promise<GlyphSnapshot> | undefined,
    epoch = 0;
  return {
    invalidate() {
      epoch++;
      cached = undefined;
      expiresAt = 0;
      inflight = undefined;
    },
    async snapshot(): Promise<GlyphSnapshot> {
      if (cached && now() < expiresAt) return cached;
      if (inflight) return inflight;
      const current = epoch;
      const pending = load()
        .then((snapshot) => {
          if (current === epoch) {
            cached = snapshot;
            expiresAt = now() + ttl;
          }
          return snapshot;
        })
        .finally(() => {
          if (inflight === pending) inflight = undefined;
        });
      inflight = pending;
      return pending;
    },
  };
}
const repository = createGlyphRepository(() => {
  const { reader, config } = getR2Runtime();
  return scanCloudGlyphs(reader, config.publicUrl);
});
let lastRevision: string | undefined;
export function invalidateGlyphSnapshot() {
  repository.invalidate();
}
export const getCloudGlyphSnapshot = async () => {
  const { reader } = getR2Runtime();
  const revision = await reader.revision?.();
  if (revision !== lastRevision) {
    lastRevision = revision;
    repository.invalidate();
  }
  return repository.snapshot();
};

function singleParam(
  params: URLSearchParams,
  name: string,
): string | undefined {
  const values = params.getAll(name);
  if (values.length > 1)
    throw new CloudStorageError("INVALID_QUERY", `${name} 不可重複。`, 400);
  return values[0];
}
export function listCloudGlyphs(
  snapshot: GlyphSnapshot,
  params: URLSearchParams,
): GlyphListResponse {
  for (const name of params.keys())
    if (!["q", "page", "pageSize"].includes(name))
      throw new CloudStorageError(
        "INVALID_QUERY",
        `不支援的查詢參數：${name.slice(0, 40)}`,
        400,
      );
  const query = (singleParam(params, "q") ?? "").trim();
  if (query.length > 100)
    throw new CloudStorageError(
      "INVALID_QUERY",
      "搜尋文字最多 100 個 UTF-16 字元。",
      400,
    );
  const pageText = singleParam(params, "page") ?? "1",
    sizeText = singleParam(params, "pageSize") ?? "30";
  if (
    !/^[1-9][0-9]*$/.test(pageText) ||
    !Number.isSafeInteger(Number(pageText))
  )
    throw new CloudStorageError("INVALID_QUERY", "page 必須是正整數。", 400);
  if (!["30", "40", "50"].includes(sizeText))
    throw new CloudStorageError(
      "INVALID_QUERY",
      "pageSize 僅支援 30、40 或 50。",
      400,
    );
  const page = Number(pageText),
    pageSize = Number(sizeText) as 30 | 40 | 50;
  const search = query.toUpperCase().replace(/^U\+/, "");
  const matched = snapshot.glyphs.filter(
    (g) =>
      !query ||
      g.character.includes(query) ||
      g.unicode.includes(search) ||
      g.filename.toUpperCase().includes(search),
  );
  const start = (page - 1) * pageSize;
  return {
    items: matched.slice(start, start + pageSize),
    query,
    page,
    pageSize,
    total: matched.length,
    totalGlyphs: snapshot.glyphs.length,
    totalCharacters: new Set(snapshot.glyphs.map((g) => g.character)).size,
    totalPages: Math.ceil(matched.length / pageSize),
    generatedAt: snapshot.generatedAt,
    ignoredObjects: snapshot.ignoredObjects,
  };
}
export function buildGlyphIndex(snapshot: GlyphSnapshot): GlyphIndexResponse {
  const grouped = new Map<string, CloudGlyph[]>();
  for (const glyph of snapshot.glyphs) {
    const variants = grouped.get(glyph.character) ?? [];
    variants.push(glyph);
    grouped.set(glyph.character, variants);
  }
  const entries = [...grouped].map(([character, variants]) => ({
    character,
    unicode: variants[0]!.unicode,
    defaultKey: variants[0]!.key,
    variants,
  }));
  return {
    characters: entries.map((entry) => entry.character),
    entries,
    totalCharacters: entries.length,
    totalGlyphs: snapshot.glyphs.length,
    generatedAt: snapshot.generatedAt,
    ignoredObjects: snapshot.ignoredObjects,
  };
}

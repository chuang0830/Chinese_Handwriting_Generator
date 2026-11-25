import type { CloudGlyph, GlyphIndexResponse } from "../../shared/cloudGlyph";
import { parseCloudGlyphKey } from "../../shared/glyphFilename";

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
export function validateManifest(value: unknown): GlyphIndexResponse {
  const invalid = () =>
    new Error(
      "The cloud handwriting index is invalid. Please refresh and try again.",
    );
  if (
    !object(value) ||
    !Array.isArray(value.entries) ||
    !Array.isArray(value.characters) ||
    typeof value.generatedAt !== "string" ||
    !Number.isInteger(value.ignoredObjects) ||
    (value.ignoredObjects as number) < 0
  )
    throw invalid();
  const characters = new Set<string>(),
    keys = new Set<string>();
  let count = 0;
  for (const entry of value.entries) {
    if (
      !object(entry) ||
      typeof entry.character !== "string" ||
      characters.has(entry.character) ||
      !Array.isArray(entry.variants) ||
      !entry.variants.length
    )
      throw invalid();
    characters.add(entry.character);
    for (const glyph of entry.variants) {
      if (
        !object(glyph) ||
        typeof glyph.key !== "string" ||
        typeof glyph.url !== "string"
      )
        throw invalid();
      const parsed = parseCloudGlyphKey(glyph.key);
      if (
        !parsed ||
        parsed.character !== entry.character ||
        parsed.unicode !== entry.unicode ||
        glyph.character !== parsed.character ||
        glyph.filename !== parsed.filename ||
        glyph.unicode !== parsed.unicode ||
        glyph.variant !== parsed.variant ||
        keys.has(glyph.key) ||
        typeof glyph.size !== "number" ||
        !Number.isFinite(glyph.size) ||
        glyph.size <= 0 ||
        (glyph.etag !== null && typeof glyph.etag !== "string") ||
        (glyph.lastModified !== null && typeof glyph.lastModified !== "string")
      )
        throw invalid();
      let url: URL;
      try {
        url = new URL(glyph.url);
      } catch {
        throw invalid();
      }
      if (url.protocol !== "https:" || url.username || url.password)
        throw invalid();
      keys.add(glyph.key);
      count++;
    }
    if (!entry.variants.some((g) => g.key === entry.defaultKey))
      throw invalid();
  }
  if (
    value.totalGlyphs !== count ||
    value.totalCharacters !== characters.size ||
    value.characters.length !== characters.size ||
    value.characters.some(
      (char) => typeof char !== "string" || !characters.has(char),
    ) ||
    new Set(value.characters).size !== characters.size
  )
    throw invalid();
  return value as unknown as GlyphIndexResponse;
}
let cacheEpoch = 0;
export function invalidateCloudManifest(notify = false) {
  cacheEpoch++;
  cache = undefined;
  expires = 0;
  inflight = undefined;
  if (notify && typeof window !== "undefined") {
    window.dispatchEvent(new Event("glyph-library-updated"));
    try {
      localStorage.setItem("glyph-library-revision", String(Date.now()));
    } catch {
      /* Cross-tab refresh is optional. */
    }
  }
}
let cache: GlyphIndexResponse | undefined,
  expires = 0,
  inflight: Promise<GlyphIndexResponse> | undefined;
export function loadCloudManifest(
  refresh = false,
): Promise<GlyphIndexResponse> {
  if (refresh) invalidateCloudManifest();
  if (!refresh && cache && Date.now() < expires) return Promise.resolve(cache);
  if (inflight) return inflight;
  const epoch = cacheEpoch;
  const pending = Promise.resolve().then(async () => {
    try {
      const response = await fetch(
        `${import.meta.env.BASE_URL}api/glyphs/manifest`,
        { cache: "no-store", signal: AbortSignal.timeout(15000) },
      );
      if (!response.ok)
        throw new Error(
          "Cloud handwriting is temporarily unavailable. Please try again.",
        );
      const result = validateManifest(await response.json());
      if (epoch === cacheEpoch) {
        cache = result;
        expires = Date.now() + 60000;
      }
      return result;
    } catch (error) {
      if (
        (error instanceof Error && error.name === "AbortError") ||
        (error instanceof Error && error.name === "TimeoutError")
      )
        throw new Error(
          "The cloud handwriting index timed out. Please try again.",
        );
      throw error instanceof Error
        ? error
        : new Error("Could not load cloud handwriting.");
    } finally {
      if (epoch === cacheEpoch) inflight = undefined;
    }
  });
  inflight = pending;
  return pending;
}
export function glyphImageUrl(
  glyph: Pick<CloudGlyph, "url" | "etag" | "lastModified">,
): string {
  const url = new URL(glyph.url);
  const version = glyph.etag ?? glyph.lastModified;
  if (version) url.searchParams.set("v", version);
  return url.toString();
}
export async function resolveCloudGlyph(char: string): Promise<CloudGlyph> {
  const manifest = await loadCloudManifest();
  const entry = manifest.entries.find((item) => item.character === char);
  const glyph = entry?.variants.find((item) => item.key === entry.defaultKey);
  if (!glyph) throw new Error(`Cloud handwriting for “${char}” is missing.`);
  return glyph;
}

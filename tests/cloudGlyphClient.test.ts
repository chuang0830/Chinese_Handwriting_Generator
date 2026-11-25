import { afterEach, expect, it, vi } from "vitest";
import type { CloudGlyph, GlyphIndexResponse } from "../shared/cloudGlyph";
export const sampleGlyph = (character = "我", variant = 0): CloudGlyph => {
  const unicode = character.codePointAt(0)!.toString(16).toUpperCase();
  const filename = `${unicode}${variant ? `_alt${variant === 1 ? "" : variant}` : ""}.png`;
  return {
    character,
    unicode,
    filename,
    key: filename,
    variant,
    url: `https://glyphs.example.com/${filename}`,
    etag: '"v1"',
    lastModified: null,
    size: 10,
  };
};
export const sampleManifest = (
  ...glyphs: CloudGlyph[]
): GlyphIndexResponse => ({
  characters: [...new Set(glyphs.map((g) => g.character))],
  entries: [...new Set(glyphs.map((g) => g.character))].map((character) => {
    const variants = glyphs.filter((g) => g.character === character);
    return {
      character,
      unicode: variants[0]!.unicode,
      defaultKey: variants[0]!.key,
      variants,
    };
  }),
  totalCharacters: new Set(glyphs.map((g) => g.character)).size,
  totalGlyphs: glyphs.length,
  generatedAt: "2026-11-24T00:00:00Z",
  ignoredObjects: 0,
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  vi.restoreAllMocks();
});
it("fetches one complete manifest without loading any PNG and coalesces callers", async () => {
  const manifest = sampleManifest(sampleGlyph(), sampleGlyph("我", 1));
  const fetch = vi.fn(async () => ({ ok: true, json: async () => manifest }));
  vi.stubGlobal("fetch", fetch);
  const { loadCloudManifest } =
    await import("../src/services/cloudGlyphLibrary");
  const [a, b] = await Promise.all([loadCloudManifest(), loadCloudManifest()]);
  expect(a).toBe(b);
  await loadCloudManifest();
  expect(fetch).toHaveBeenCalledOnce();
  expect(fetch.mock.calls[0]).toMatchObject([
    "/api/glyphs/manifest",
    { cache: "no-store" },
  ]);
});
it("refreshes additions without redeploying or retaining a failed manifest", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce({ ok: false })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => sampleManifest(sampleGlyph()),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => sampleManifest(sampleGlyph(), sampleGlyph("愛")),
    });
  vi.stubGlobal("fetch", fetch);
  const { loadCloudManifest } =
    await import("../src/services/cloudGlyphLibrary");
  await expect(loadCloudManifest()).rejects.toThrow("temporarily unavailable");
  expect((await loadCloudManifest()).totalCharacters).toBe(1);
  expect((await loadCloudManifest(true)).totalCharacters).toBe(2);
});
it("evicts expired index snapshots", async () => {
  let now = 0;
  vi.spyOn(Date, "now").mockImplementation(() => now);
  const fetch = vi.fn(async () => ({
    ok: true,
    json: async () => sampleManifest(sampleGlyph()),
  }));
  vi.stubGlobal("fetch", fetch);
  const { loadCloudManifest } =
    await import("../src/services/cloudGlyphLibrary");
  await loadCloudManifest();
  now = 60001;
  await loadCloudManifest();
  expect(fetch).toHaveBeenCalledTimes(2);
});
it("supports a valid empty cloud library", async () => {
  const { validateManifest } =
    await import("../src/services/cloudGlyphLibrary");
  expect(validateManifest(sampleManifest()).characters).toEqual([]);
});
it.each([
  "counts",
  "unsafe-url",
  "wrong-codepoint",
  "duplicate",
  "default",
  "filename",
])("rejects invalid manifest %s", async (mode) => {
  const manifest = sampleManifest(sampleGlyph());
  if (mode === "counts") manifest.totalGlyphs = 2;
  if (mode === "unsafe-url")
    manifest.entries[0]!.variants[0]!.url = "javascript:alert(1)";
  if (mode === "wrong-codepoint")
    manifest.entries[0]!.variants[0]!.character = "你";
  if (mode === "duplicate")
    manifest.entries = [...manifest.entries, manifest.entries[0]!];
  if (mode === "default") manifest.entries[0]!.defaultKey = "no.png";
  if (mode === "filename")
    manifest.entries[0]!.variants[0]!.filename = "bad.png";
  const { validateManifest } =
    await import("../src/services/cloudGlyphLibrary");
  expect(() => validateManifest(manifest)).toThrow("invalid");
});
it("versions image URLs so replacing an object cannot reuse cached old artwork", async () => {
  const { glyphImageUrl } = await import("../src/services/cloudGlyphLibrary");
  const glyph = sampleGlyph();
  const before = glyphImageUrl(glyph);
  glyph.etag = '"v2"';
  expect(glyphImageUrl(glyph)).not.toBe(before);
  expect(new URL(glyphImageUrl(glyph)).searchParams.get("v")).toBe('"v2"');
});
it("resolves alt-only characters from the cloud and never falls back to a local URL", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => ({
      ok: true,
      json: async () =>
        url.includes(encodeURIComponent("愛"))
          ? sampleManifest()
          : sampleManifest(sampleGlyph("𠀀", 2)),
    })),
  );
  const { resolveCloudGlyph } =
    await import("../src/services/cloudGlyphLibrary");
  expect((await resolveCloudGlyph("𠀀")).key).toBe("20000_alt2.png");
  await expect(resolveCloudGlyph("愛")).rejects.toThrow("missing");
});

it("a forced refresh cannot reuse a stale in-flight manifest", async () => {
  let resolveOld!: (value: unknown) => void;
  const old = sampleManifest(sampleGlyph());
  const fresh = sampleManifest(sampleGlyph(), sampleGlyph("愛"));
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveOld = resolve;
          }),
      )
      .mockResolvedValueOnce({ ok: true, json: async () => fresh }),
  );
  const { loadCloudManifest } =
    await import("../src/services/cloudGlyphLibrary");
  const pending = loadCloudManifest();
  await Promise.resolve();
  expect((await loadCloudManifest(true)).totalGlyphs).toBe(2);
  resolveOld({ ok: true, json: async () => old });
  await pending;
  expect((await loadCloudManifest()).totalGlyphs).toBe(2);
});
it("requests only required characters and coalesces equivalent character sets", async () => {
  const send = vi
    .fn<typeof fetch>()
    .mockResolvedValue(
      new Response(
        JSON.stringify(sampleManifest(sampleGlyph("我"), sampleGlyph("愛"))),
      ),
    );
  vi.stubGlobal("fetch", send);
  const { loadCloudManifest } =
    await import("../src/services/cloudGlyphLibrary");
  await Promise.all([
    loadCloudManifest(false, "我愛我"),
    loadCloudManifest(false, "愛 我"),
  ]);
  expect(send).toHaveBeenCalledOnce();
  const endpoint = new URL(
    String(send.mock.calls[0]?.[0]),
    "https://example.com",
  );
  expect(new Set(Array.from(endpoint.searchParams.get("chars")!))).toEqual(
    new Set(["我", "愛"]),
  );
  expect(endpoint.searchParams.size).toBe(1);
});

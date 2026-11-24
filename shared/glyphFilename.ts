import type { CloudGlyph } from "./cloudGlyph";
export function parseCloudGlyphKey(
  key: string,
): Pick<
  CloudGlyph,
  "key" | "filename" | "character" | "unicode" | "variant"
> | null {
  // Keep a single namespace. Root PNGs and the optional glyphs/ folder are supported.
  const match =
    /^(?:glyphs\/)?([0-9A-F]{1,6})(?:_alt([2-9][0-9]*|1[0-9]+)?)?\.png$/.exec(
      key,
    );
  if (!match) return null;
  const unicode = match[1]!;
  const code = Number.parseInt(unicode, 16);
  if (
    code > 0x10ffff ||
    (code >= 0xd800 && code <= 0xdfff) ||
    code.toString(16).toUpperCase() !== unicode
  )
    return null;
  const filename = key.split("/").at(-1)!;
  const variant = filename.includes("_alt")
    ? match[2]
      ? Number(match[2])
      : 1
    : 0;
  if (!Number.isSafeInteger(variant)) return null;
  return {
    key,
    filename,
    character: String.fromCodePoint(code),
    unicode,
    variant,
  };
}

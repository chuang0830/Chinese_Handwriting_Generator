import type { Phrase } from "../types/phrase";

export interface GlyphEntry {
  character: string;
  unicode: string;
  filename: string;
}

export function parseGlyphFilename(filename: string): GlyphEntry | null {
  if (!/^[0-9A-F]{1,6}\.png$/.test(filename)) return null;
  const hex = filename.slice(0, -4);
  const code = Number.parseInt(hex, 16);
  if (
    code > 0x10ffff ||
    (code >= 0xd800 && code <= 0xdfff) ||
    code.toString(16).toUpperCase() !== hex
  )
    return null;
  return { character: String.fromCodePoint(code), unicode: hex, filename };
}

export function describeGlyph(character: string): GlyphEntry {
  const unicode = character.codePointAt(0)!.toString(16).toUpperCase();
  return { character, unicode, filename: `${unicode}.png` };
}

export function searchGlyphs<T extends GlyphEntry>(
  entries: readonly T[],
  query: string,
): T[] {
  const search = query.trim().toUpperCase();
  return entries.filter(
    (entry) =>
      !search ||
      entry.character.includes(query.trim()) ||
      entry.unicode.includes(search.replace(/^U\+/, "")) ||
      entry.filename.toUpperCase().includes(search),
  );
}

export function glyphStatistics(
  phrases: readonly Pick<Phrase, "chinese">[],
  available: readonly string[],
) {
  const required = [
    ...new Set(
      phrases.flatMap((phrase) =>
        Array.from(phrase.chinese).filter((char) => !/\s/u.test(char)),
      ),
    ),
  ];
  const existing = new Set(available);
  const missing = required
    .filter((char) => !existing.has(char))
    .map(describeGlyph);
  return {
    total: existing.size,
    required: required.length,
    completed: required.length - missing.length,
    missing,
  };
}

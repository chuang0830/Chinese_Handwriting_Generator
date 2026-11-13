export function getGlyphPath(char: string): string {
  if (Array.from(char).length !== 1 || /[\uD800-\uDFFF]/u.test(char))
    throw new Error("Expected one valid Unicode character.");
  return `${import.meta.env.BASE_URL}glyphs/${char.codePointAt(0)!.toString(16).toUpperCase()}.png`;
}
export function missingGlyphs(
  text: string,
  available: ReadonlySet<string>,
): string[] {
  return [
    ...new Set(
      Array.from(text).filter((c) => !/\s/u.test(c) && !available.has(c)),
    ),
  ];
}

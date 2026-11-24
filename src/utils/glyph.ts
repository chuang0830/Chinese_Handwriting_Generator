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

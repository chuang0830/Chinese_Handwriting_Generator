/** Public JSON contracts. Credentials and SDK clients must stay in server/. */
export interface CloudGlyph {
  key: string;
  filename: string;
  character: string;
  unicode: string;
  /** 0 = standard PNG, 1 = _alt, 2 = _alt2, etc. */
  variant: number;
  url: string;
  size: number;
  lastModified: string | null;
  etag: string | null;
}
export interface GlyphSnapshot {
  glyphs: readonly CloudGlyph[];
  generatedAt: string;
  ignoredObjects: number;
}
export interface GlyphListResponse {
  items: readonly CloudGlyph[];
  query: string;
  totalGlyphs: number;
  totalCharacters: number;
  page: number;
  pageSize: 30 | 40 | 50;
  total: number;
  totalPages: number;
  generatedAt: string;
  ignoredObjects: number;
}
export interface GlyphIndexEntry {
  character: string;
  unicode: string;
  /** Standard filename wins; otherwise the lowest available alternative wins. */
  defaultKey: string;
  variants: readonly CloudGlyph[];
}
export interface GlyphIndexResponse {
  characters: readonly string[];
  entries: readonly GlyphIndexEntry[];
  totalCharacters: number;
  totalGlyphs: number;
  generatedAt: string;
  ignoredObjects: number;
}
export interface ApiErrorBody {
  error: { code: string; message: string };
}

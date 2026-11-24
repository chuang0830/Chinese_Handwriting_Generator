export interface GlyphBatchItem {
  id: number;
  character: string;
  filename: string;
  key: string;
  pngBase64: string;
  overwrite: boolean;
  expectedEtag?: string;
}
export interface GlyphBatchResult {
  id: number;
  filename: string;
  status: "success" | "failed";
  code?: string;
  message?: string;
}
export interface GlyphBatchResponse {
  results: GlyphBatchResult[];
}

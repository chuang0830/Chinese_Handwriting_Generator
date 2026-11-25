export interface GlyphDemand {
  character: string;
  unicode: string;
  filename: string;
  count: number;
  missingCount: number;
  lastSeen: string;
  available: boolean;
}
export interface DemandList {
  items: GlyphDemand[];
  total: number;
  totalTracked: number;
  missing: number;
  completed: number;
  page: number;
  pageSize: number;
  totalPages: number;
}
export function demandCharacters(text: string): string[] {
  return [
    ...new Set(
      Array.from(text).filter((char) =>
        /^[\p{Unified_Ideograph}〇]$/u.test(char),
      ),
    ),
  ];
}

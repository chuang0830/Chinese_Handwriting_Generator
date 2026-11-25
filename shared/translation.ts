export const MAX_TRANSLATION_CHARACTERS = 100;
export const MAX_ARTWORK_CHARACTERS = 20;
export function countChineseCharacters(text: string): number {
  return Array.from(text).filter((character) =>
    /^[\p{Unified_Ideograph}〇]$/u.test(character),
  ).length;
}
export interface TranslationRequest {
  text: string;
}
export interface TranslationResponse {
  translatedText: string;
  targetLanguage: "zh-Hant";
  characterCount: number;
  exceedsArtworkLimit: boolean;
  warning: string | null;
  detectedLanguage: { language: string; score: number };
}

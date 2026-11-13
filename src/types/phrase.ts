export type PhraseCategory = "love" | "friendship" | "wishes" | "life";
export interface Phrase {
  id: string;
  category: PhraseCategory;
  english: string;
  chinese: string;
}

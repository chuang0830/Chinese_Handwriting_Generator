import type { Phrase, PhraseCategory } from "../types/phrase";
export const phrases: Phrase[] = [
  {
    id: "love-001",
    category: "love",
    english: "I love you",
    chinese: "我愛你",
  },
  {
    id: "love-002",
    category: "love",
    english: "I miss you",
    chinese: "我想你",
  },
  {
    id: "love-003",
    category: "love",
    english: "You mean so much to me",
    chinese: "你對我很重要",
  },
  {
    id: "love-004",
    category: "love",
    english: "Life is better with you",
    chinese: "有你真好",
  },
  {
    id: "love-005",
    category: "love",
    english: "Always by your side",
    chinese: "永遠陪著你",
  },
  {
    id: "friendship-001",
    category: "friendship",
    english: "Thank you for being there for me",
    chinese: "謝謝你的陪伴",
  },
  {
    id: "friendship-002",
    category: "friendship",
    english: "A friend for life",
    chinese: "一輩子的朋友",
  },
  {
    id: "friendship-003",
    category: "friendship",
    english: "So glad we met",
    chinese: "很開心遇見你",
  },
  {
    id: "friendship-004",
    category: "friendship",
    english: "You understand me",
    chinese: "你懂我",
  },
  {
    id: "friendship-005",
    category: "friendship",
    english: "Life is better together",
    chinese: "一起讓生活更美好",
  },
  {
    id: "wishes-001",
    category: "wishes",
    english: "Be happy every day",
    chinese: "天天開心",
  },
  {
    id: "wishes-002",
    category: "wishes",
    english: "May your wishes come true",
    chinese: "心想事成",
  },
  {
    id: "wishes-003",
    category: "wishes",
    english: "Wishing you peace and joy",
    chinese: "平安喜樂",
  },
  {
    id: "wishes-004",
    category: "wishes",
    english: "Good luck",
    chinese: "祝你好運",
  },
  {
    id: "wishes-005",
    category: "wishes",
    english: "Happy birthday",
    chinese: "生日快樂",
  },
  {
    id: "life-001",
    category: "life",
    english: "Love yourself",
    chinese: "愛自己",
  },
  {
    id: "life-002",
    category: "life",
    english: "Live in the moment",
    chinese: "活在當下",
  },
  {
    id: "life-003",
    category: "life",
    english: "Take your time",
    chinese: "慢慢來",
  },
  {
    id: "life-004",
    category: "life",
    english: "Keep going",
    chinese: "繼續前進",
  },
  {
    id: "life-005",
    category: "life",
    english: "Cherish the little joys",
    chinese: "珍惜生活中的小美好",
  },
];
export const filterPhrases = (category: PhraseCategory) =>
  phrases.filter((p) => p.category === category);

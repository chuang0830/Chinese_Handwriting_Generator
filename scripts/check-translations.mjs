import process from "node:process";
import console from "node:console";
import { URL } from "node:url";
const { fetch, AbortSignal } = globalThis;
// Real API acceptance probe. No provider credentials are read or printed.
// Run against an already running local Vercel development server.
const origin = process.argv[2] ?? "http://localhost:3000";
const url = new URL(origin);
if (
  !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
  url.origin !== origin
) {
  throw new Error("Only a local origin without a trailing slash is supported.");
}
const cases = [
  ["en", "I love you", "我愛你；愛情"],
  ["en", "You mean the world to me", "你對我很重要；不可直譯為世界"],
  ["es", "Te necesito", "我需要你；不可誤譯成我愛你"],
  ["es", "Que tengas un buen día", "祝你有美好的一天；祝福"],
  ["ja", "お誕生日おめでとう", "生日快樂"],
  ["ko", "항상 행복하길 바라", "希望你一直幸福"],
  ["fr", "Prends soin de toi", "好好照顧自己"],
  ["zh-Hans", "愿你每天都快乐", "願你每天都快樂；繁體"],
  ["en", "Keep going, one step at a time", "一步一步繼續前進；人生短句"],
  ["ambiguous", "love", "短單字辨識可能不確定；需人工檢查"],
];
console.log(
  "Real translation results; wording and meaning require human review.",
);
console.log(
  "This run sends 10 requests (total source characters: " +
    cases.reduce((n, [, text]) => n + Array.from(text).length, 0) +
    ").",
);
for (const [language, text, review] of cases) {
  try {
    const response = await fetch(`${origin}/api/translate`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: origin },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) {
      console.error(
        `HTTP ${response.status}; stopped to avoid retries or extra usage.`,
      );
      process.exitCode = 1;
      break;
    }
    const result = await response.json();
    if (
      result.targetLanguage !== "zh-Hant" ||
      typeof result.translatedText !== "string" ||
      !result.translatedText.trim()
    ) {
      throw new Error("Invalid translation response");
    }
    console.log(
      JSON.stringify(
        {
          sourceLanguage: language,
          source: text,
          translated: result.translatedText,
          detected: result.detectedLanguage,
          exceedsArtworkLimit: result.exceedsArtworkLimit,
          review,
        },
        null,
        2,
      ),
    );
  } catch {
    console.error(
      "Unable to complete local API verification. Start yarn dev and verify its port; no automatic retries were made.",
    );
    process.exitCode = 1;
    break;
  }
}

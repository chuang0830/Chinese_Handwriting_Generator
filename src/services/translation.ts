import {
  MAX_TRANSLATION_CHARACTERS,
  MAX_ARTWORK_CHARACTERS,
  countChineseCharacters,
  type TranslationResponse,
} from "../../shared/translation";
const messages: Record<string, string> = {
  TRANSLATION_INVALID_INPUT: "Enter between 1 and 100 valid characters.",
  TRANSLATION_INVALID_ORIGIN:
    "Translation is not available from this website address.",
  TRANSLATION_NOT_CONFIGURED:
    "Translation is not available yet. You can choose a curated phrase.",
  TRANSLATION_ACCESS_DENIED:
    "Translation is unavailable. Please contact the site owner.",
  TRANSLATION_QUOTA_EXCEEDED:
    "The translation allowance has been used up. Please try again later or choose a curated phrase.",
  TRANSLATION_RATE_LIMIT:
    "Too many translation requests. Please wait a minute and try again.",
  TRANSLATION_BUSY: "Translation is busy. Please try again shortly.",
  TRANSLATION_TIMEOUT: "Translation timed out. Please try again.",
  TRANSLATION_INPUT_UNSUPPORTED:
    "We could not translate this text. Please try a different phrase.",
};
export class TranslationError extends Error {
  constructor(
    message: string,
    public code: string,
  ) {
    super(message);
  }
}
export function validateTranslation(value: unknown): TranslationResponse {
  const result = value as TranslationResponse | null;
  if (
    !result ||
    typeof result !== "object" ||
    typeof result.translatedText !== "string" ||
    !result.translatedText.trim() ||
    result.translatedText.length > 10000 ||
    result.targetLanguage !== "zh-Hant" ||
    result.characterCount !== countChineseCharacters(result.translatedText) ||
    result.exceedsArtworkLimit !==
      result.characterCount > MAX_ARTWORK_CHARACTERS ||
    (result.warning !== null && typeof result.warning !== "string") ||
    !result.detectedLanguage ||
    typeof result.detectedLanguage.language !== "string" ||
    !/^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/.test(
      result.detectedLanguage.language,
    ) ||
    !Number.isFinite(result.detectedLanguage.score) ||
    result.detectedLanguage.score < 0 ||
    result.detectedLanguage.score > 1
  )
    throw new TranslationError(
      "The translation response was incomplete. Please try again.",
      "INVALID_RESPONSE",
    );
  return result;
}
export async function requestTranslation(
  text: string,
  signal: AbortSignal,
): Promise<TranslationResponse> {
  const input = text.trim();
  if (!input || Array.from(input).length > MAX_TRANSLATION_CHARACTERS)
    throw new TranslationError(
      "Enter between 1 and 100 characters.",
      "INVALID_INPUT",
    );
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}api/translate`, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: input }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    });
    if (!response.ok) {
      let code = "TRANSLATION_UNAVAILABLE";
      try {
        const body = await response.json();
        if (typeof body?.error?.code === "string") code = body.error.code;
      } catch {
        /* Platform errors may not be JSON. */
      }
      throw new TranslationError(
        messages[code] ??
          "Translation is temporarily unavailable. Please try again.",
        code,
      );
    }
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new TranslationError(
        "The translation response was incomplete. Please try again.",
        "INVALID_RESPONSE",
      );
    }
    return validateTranslation(body);
  } catch (error) {
    if (signal.aborted) throw error;
    if (error instanceof TranslationError) throw error;
    if (
      error instanceof Error &&
      ["AbortError", "TimeoutError"].includes(error.name)
    )
      throw new TranslationError(
        messages.TRANSLATION_TIMEOUT!,
        "TRANSLATION_TIMEOUT",
      );
    throw new TranslationError(
      "Could not connect. Check your connection and try again.",
      "NETWORK_ERROR",
    );
  }
}

import { CloudStorageError } from "../errors.js";
import {
  countChineseCharacters,
  MAX_ARTWORK_CHARACTERS,
} from "../../shared/translation.js";
import type { TranslationResponse } from "../../shared/translation.js";
export interface TranslatorConfig {
  key: string;
  region?: string;
  origin: string;
}
export function readTranslatorConfig(
  env: NodeJS.ProcessEnv = process.env,
): TranslatorConfig {
  const key = env.AZURE_TRANSLATOR_KEY?.trim();
  const region = env.AZURE_TRANSLATOR_REGION?.trim();
  const origin = env.TRANSLATOR_ALLOWED_ORIGIN ?? env.ADMIN_ALLOWED_ORIGIN;
  if (!key || !origin)
    throw new CloudStorageError(
      "TRANSLATION_NOT_CONFIGURED",
      "翻譯服務尚未設定，請管理者設定 Azure Translator 金鑰與網站來源。",
      503,
    );
  if (
    !/^[A-Za-z0-9_-]{16,256}$/.test(key) ||
    (region && !/^[a-z0-9-]{2,40}$/.test(region))
  )
    throw new CloudStorageError(
      "TRANSLATION_CONFIG_INVALID",
      "翻譯服務金鑰或區域設定不正確。",
      503,
    );
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    throw new CloudStorageError(
      "TRANSLATION_CONFIG_INVALID",
      "翻譯網站來源設定不正確。",
      503,
    );
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (
    url.origin !== origin ||
    url.username ||
    url.password ||
    (url.protocol !== "https:" &&
      !(url.protocol === "http:" && local && env.VERCEL_ENV !== "production"))
  )
    throw new CloudStorageError(
      "TRANSLATION_CONFIG_INVALID",
      "翻譯網站來源必須是 HTTPS origin；僅本機開發可使用 HTTP。",
      503,
    );
  return { key, region: region || undefined, origin };
}
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
function invalidResponse() {
  return new CloudStorageError(
    "TRANSLATION_INVALID_RESPONSE",
    "翻譯結果不完整，請稍後重試。",
    502,
  );
}
export function parseTranslationResponse(value: unknown): TranslationResponse {
  if (!Array.isArray(value) || value.length !== 1 || !object(value[0]))
    throw invalidResponse();
  const result = value[0],
    language = result.detectedLanguage;
  if (
    !object(language) ||
    typeof language.language !== "string" ||
    !/^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/.test(language.language) ||
    typeof language.score !== "number" ||
    !Number.isFinite(language.score) ||
    language.score < 0 ||
    language.score > 1 ||
    !Array.isArray(result.translations) ||
    result.translations.length !== 1 ||
    !object(result.translations[0])
  )
    throw invalidResponse();
  const translation = result.translations[0];
  if (
    translation.to !== "zh-Hant" ||
    typeof translation.text !== "string" ||
    !translation.text.trim() ||
    translation.text.length > 10000
  )
    throw invalidResponse();
  const characterCount = countChineseCharacters(translation.text);
  const exceedsArtworkLimit = characterCount > MAX_ARTWORK_CHARACTERS;
  return {
    translatedText: translation.text,
    characterCount,
    exceedsArtworkLimit,
    warning: exceedsArtworkLimit
      ? "中文超過 20 字，請縮短原文或修改中文後再產生作品。"
      : null,
    targetLanguage: "zh-Hant",
    detectedLanguage: { language: language.language, score: language.score },
  };
}
async function readProviderJson(response: Response): Promise<unknown> {
  if (
    !response.body ||
    Number(response.headers.get("Content-Length") ?? 0) > 65536
  )
    throw invalidResponse();
  const reader = response.body.getReader(),
    chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const item = await reader.read();
      if (item.done) break;
      size += item.value.byteLength;
      if (size > 65536) {
        await reader.cancel();
        throw invalidResponse();
      }
      chunks.push(item.value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  } catch (error) {
    if (error instanceof CloudStorageError) throw error;
    if (
      error instanceof Error &&
      ["AbortError", "TimeoutError"].includes(error.name)
    )
      throw error;
    throw invalidResponse();
  } finally {
    reader.releaseLock();
  }
}
export async function translateText(
  text: string,
  config: TranslatorConfig,
  send: typeof fetch = fetch,
): Promise<TranslationResponse> {
  try {
    // Fixed host, no redirects and no client-provided endpoint/language prevents proxying secrets.
    const response = await send(
      "https://api.cognitive.microsofttranslator.com/translate?api-version=3.0&to=zh-Hant&textType=plain",
      {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(10000),
        headers: {
          "Content-Type": "application/json; charset=UTF-8",
          "Ocp-Apim-Subscription-Key": config.key,
          ...(config.region
            ? { "Ocp-Apim-Subscription-Region": config.region }
            : {}),
        },
        body: JSON.stringify([{ Text: text }]),
      },
    );
    if (!response.ok) {
      if (response.status === 403) {
        let body: unknown;
        try {
          body = await readProviderJson(response);
        } catch {
          /* Never disclose provider bodies. */
        }
        if (
          object(body) &&
          object(body.error) &&
          Number(body.error.code) === 403001
        )
          throw new CloudStorageError(
            "TRANSLATION_QUOTA_EXCEEDED",
            "翻譯免費額度已用完，請等待額度重設或由管理者檢查方案。",
            503,
          );
      } else {
        await response.body?.cancel();
      }
      if (response.status === 401 || response.status === 403)
        throw new CloudStorageError(
          "TRANSLATION_ACCESS_DENIED",
          "翻譯服務驗證失敗，請管理者確認金鑰、區域及服務權限。",
          503,
        );
      if (response.status === 429)
        throw new CloudStorageError(
          "TRANSLATION_RATE_LIMIT",
          "翻譯請求過於頻繁，請稍後重試。",
          429,
        );
      if (response.status === 400)
        throw new CloudStorageError(
          "TRANSLATION_INPUT_UNSUPPORTED",
          "無法翻譯這段文字，請修改內容後重試。",
          422,
        );
      throw new CloudStorageError(
        "TRANSLATION_UNAVAILABLE",
        "翻譯服務暫時無法使用，請稍後重試。",
        503,
      );
    }
    return parseTranslationResponse(await readProviderJson(response));
  } catch (error) {
    if (error instanceof CloudStorageError) throw error;
    if (
      error instanceof Error &&
      ["AbortError", "TimeoutError"].includes(error.name)
    )
      throw new CloudStorageError(
        "TRANSLATION_TIMEOUT",
        "翻譯連線逾時，請稍後重試。",
        504,
      );
    throw new CloudStorageError(
      "TRANSLATION_NETWORK_ERROR",
      "無法連線到翻譯服務，請稍後重試。",
      503,
    );
  }
}

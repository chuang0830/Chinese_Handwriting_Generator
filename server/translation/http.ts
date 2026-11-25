import { createHash } from "node:crypto";
import type { ServerResponse } from "node:http";
import { CloudStorageError } from "../errors.js";
import {
  readJson,
  json,
  failure,
  requireMethod,
  type ApiRequest,
} from "../admin/request.js";
import { MAX_TRANSLATION_CHARACTERS } from "../../shared/translation.js";
import { readTranslatorConfig, translateText } from "./translator.js";
export function validateTranslationInput(
  body: Record<string, unknown>,
): string {
  if (Object.keys(body).length !== 1 || typeof body.text !== "string")
    throw new CloudStorageError(
      "TRANSLATION_INVALID_INPUT",
      "請只提供 text 文字欄位。",
      400,
    );
  const text = body.text.trim();
  const characters = Array.from(text);
  if (
    !text ||
    characters.length > MAX_TRANSLATION_CHARACTERS ||
    characters.some((character) => {
      const code = character.codePointAt(0)!;
      return (
        (code < 32 && ![9, 10, 13].includes(code)) ||
        code === 127 ||
        (code >= 0xd800 && code <= 0xdfff)
      );
    })
  )
    throw new CloudStorageError(
      "TRANSLATION_INVALID_INPUT",
      "請輸入 1–100 個有效字元，支援換行。",
      400,
    );
  return text;
}
/** Best-effort limits per function instance, not a distributed/monthly billing cap. */
export function createTranslationLimiter(now = Date.now) {
  const windows = new Map<string, { count: number; until: number }>();
  let until = 0,
    count = 0,
    characters = 0;
  return (ip: string, length: number) => {
    const time = now();
    if (time >= until) {
      until = time + 60000;
      count = 0;
      characters = 0;
    }
    for (const [key, value] of windows)
      if (value.until <= time) windows.delete(key);
    const key = createHash("sha256").update(ip).digest("hex");
    const value = windows.get(key) ?? { count: 0, until: time + 60000 };
    if (
      value.count >= 10 ||
      count >= 60 ||
      characters + length > 6000 ||
      (!windows.has(key) && windows.size >= 1000)
    )
      throw new CloudStorageError(
        "TRANSLATION_RATE_LIMIT",
        "翻譯請求過於頻繁，請等待一分鐘後重試。",
        429,
      );
    value.count++;
    count++;
    characters += length;
    windows.set(key, value);
  };
}
interface TranslationDependencies {
  config: typeof readTranslatorConfig;
  translate: typeof translateText;
  limit: ReturnType<typeof createTranslationLimiter>;
}
const defaults: TranslationDependencies = {
  config: readTranslatorConfig,
  translate: translateText,
  limit: createTranslationLimiter(),
};
export function createTranslationHandler(
  deps: TranslationDependencies = defaults,
) {
  let active = 0;
  return async (request: ApiRequest, response: ServerResponse) => {
    try {
      requireMethod(request, response, "POST");
      const config = deps.config();
      if (request.headers.origin !== config.origin)
        throw new CloudStorageError(
          "TRANSLATION_INVALID_ORIGIN",
          "翻譯請求來源不被允許。",
          403,
        );
      const text = validateTranslationInput(await readJson(request, 8192));
      const forwarded =
        request.headers["x-vercel-forwarded-for"] ??
        request.headers["x-forwarded-for"];
      const ip =
        typeof forwarded === "string"
          ? forwarded.split(",")[0]!.trim()
          : (request.socket?.remoteAddress ?? "local");
      deps.limit(ip, Array.from(text).length);
      if (active >= 2)
        throw new CloudStorageError(
          "TRANSLATION_BUSY",
          "翻譯服務忙碌，請稍後重試。",
          429,
        );
      active++;
      try {
        json(response, 200, await deps.translate(text, config));
      } finally {
        active--;
      }
    } catch (error) {
      failure(
        response,
        error instanceof CloudStorageError
          ? error
          : new CloudStorageError(
              "TRANSLATION_UNAVAILABLE",
              "翻譯服務暫時無法使用，請稍後重試。",
              503,
            ),
      );
    }
  };
}

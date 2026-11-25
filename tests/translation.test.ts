import { afterEach, describe, expect, it, vi } from "vitest";
import { createServer, type ServerResponse } from "node:http";
import {
  createTranslationHandler,
  createTranslationLimiter,
  validateTranslationInput,
} from "../server/translation/http";
import {
  parseTranslationResponse,
  readTranslatorConfig,
  translateText,
} from "../server/translation/translator";
import type { ApiRequest } from "../server/admin/request";
const env = {
  AZURE_TRANSLATOR_KEY: "private-translator-key-1234",
  AZURE_TRANSLATOR_REGION: "eastasia",
  ADMIN_ALLOWED_ORIGIN: "http://localhost:3000",
};
const config = readTranslatorConfig(env);
const fixture = (language = "en", text = "我愛你") => [
  {
    detectedLanguage: { language, score: 0.99 },
    translations: [{ text, to: "zh-Hant" }],
  },
];
afterEach(() => vi.restoreAllMocks());
describe("Translator configuration and input", () => {
  it("uses server-side key, optional region and existing app origin", () => {
    expect(config).toMatchObject({
      key: env.AZURE_TRANSLATOR_KEY,
      origin: env.ADMIN_ALLOWED_ORIGIN,
    });
    expect(
      readTranslatorConfig({ ...env, AZURE_TRANSLATOR_REGION: "" }).region,
    ).toBeUndefined();
    expect(
      readTranslatorConfig({
        ...env,
        TRANSLATOR_ALLOWED_ORIGIN: "https://example.com",
      }).origin,
    ).toBe("https://example.com");
  });
  it.each([
    {},
    { ...env, AZURE_TRANSLATOR_KEY: "" },
    { ...env, AZURE_TRANSLATOR_REGION: "bad\nregion" },
    { ...env, ADMIN_ALLOWED_ORIGIN: "https://example.com/" },
    { ...env, ADMIN_ALLOWED_ORIGIN: "http://example.com" },
    { ...env, VERCEL_ENV: "production" },
  ])("fails closed for invalid config", (value) => {
    expect(() => readTranslatorConfig(value)).toThrow();
  });
  it.each([
    "I love you",
    "Te extraño",
    "おめでとう",
    "사랑해",
    "我爱你",
    "𠮷".repeat(100),
  ])("accepts multilingual input", (text) => {
    expect(validateTranslationInput({ text })).toBe(text);
  });
  it("accepts exactly one hundred characters and rejects the next", () => {
    expect(validateTranslationInput({ text: "a".repeat(100) })).toHaveLength(
      100,
    );
    expect(() => validateTranslationInput({ text: "a".repeat(101) })).toThrow(
      "1–100",
    );
  });
  it("trims text and preserves line breaks", () => {
    expect(validateTranslationInput({ text: "  hello\nworld  " })).toBe(
      "hello\nworld",
    );
  });
  it.each([
    {},
    { text: "" },
    { text: "   " },
    { text: 12 },
    { text: "a".repeat(101) },
    { text: "\u0000hello" },
    { text: "\uD800" },
    { text: "hello", to: "en" },
    { text: "hello", endpoint: "https://evil.example" },
  ])("rejects invalid or excessive input", (body) => {
    expect(() => validateTranslationInput(body)).toThrow();
  });
});
describe("Azure provider adapter", () => {
  it("keeps a long translation intact and marks it for editing instead of truncating", () => {
    const text = "愛".repeat(21);
    expect(parseTranslationResponse(fixture("en", text))).toMatchObject({
      translatedText: text,
      characterCount: 21,
      exceedsArtworkLimit: true,
      warning: expect.stringContaining("修改中文"),
    });
  });
  it("accepts twenty supplementary Chinese characters without counting punctuation or spaces", () => {
    expect(
      parseTranslationResponse(fixture("en", "𠮷".repeat(20) + "，！ ")),
    ).toMatchObject({
      characterCount: 20,
      exceedsArtworkLimit: false,
      warning: null,
    });
  });
  it("uses a fixed HTTPS host, autodetection, plain text and zh-Hant without retries", async () => {
    const send = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(JSON.stringify(fixture())));
    const result = await translateText("I love you", config, send);
    expect(result).toEqual({
      translatedText: "我愛你",
      characterCount: 3,
      exceedsArtworkLimit: false,
      warning: null,
      targetLanguage: "zh-Hant",
      detectedLanguage: { language: "en", score: 0.99 },
    });
    expect(send).toHaveBeenCalledOnce();
    const [endpoint, options] = send.mock.calls[0]!;
    expect(String(endpoint)).toContain("to=zh-Hant");
    expect(String(endpoint)).not.toContain("from=");
    expect(options).toMatchObject({
      method: "POST",
      redirect: "error",
      headers: {
        "Ocp-Apim-Subscription-Key": env.AZURE_TRANSLATOR_KEY,
        "Ocp-Apim-Subscription-Region": "eastasia",
      },
      body: JSON.stringify([{ Text: "I love you" }]),
    });
    expect(JSON.stringify(result)).not.toContain(env.AZURE_TRANSLATOR_KEY);
  });
  it.each(["en", "es", "ja", "ko", "zh-Hans"])(
    "parses %s detection without hard-coded translations",
    async (language) => {
      const result = await translateText(
        "sample",
        { ...config, region: undefined },
        vi
          .fn<typeof fetch>()
          .mockResolvedValue(
            new Response(JSON.stringify(fixture(language, "測試"))),
          ),
      );
      expect(result.detectedLanguage.language).toBe(language);
      expect(result.translatedText).toBe("測試");
    },
  );
  it.each([
    [401, "TRANSLATION_ACCESS_DENIED", 503],
    [403, "TRANSLATION_ACCESS_DENIED", 503],
    [429, "TRANSLATION_RATE_LIMIT", 429],
    [400, "TRANSLATION_INPUT_UNSUPPORTED", 422],
    [500, "TRANSLATION_UNAVAILABLE", 503],
    [503, "TRANSLATION_UNAVAILABLE", 503],
  ])("sanitizes provider HTTP %s", async (status, code, localStatus) => {
    const send = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(
          JSON.stringify({ error: { message: env.AZURE_TRANSLATOR_KEY } }),
          { status: status as number },
        ),
      );
    await expect(translateText("hello", config, send)).rejects.toMatchObject({
      code,
      status: localStatus,
    });
    try {
      await translateText("hello", config, send);
    } catch (e) {
      expect(JSON.stringify(e)).not.toContain(env.AZURE_TRANSLATOR_KEY);
    }
  });
  it("distinguishes exhausted free quota from permission failures", async () => {
    await expect(
      translateText(
        "hello",
        config,
        vi
          .fn<typeof fetch>()
          .mockResolvedValue(
            new Response(
              JSON.stringify({ error: { code: 403001, message: "secret" } }),
              { status: 403 },
            ),
          ),
      ),
    ).rejects.toMatchObject({ code: "TRANSLATION_QUOTA_EXCEEDED" });
  });
  it.each(["AbortError", "TimeoutError", "TypeError"])(
    "handles %s without exposing network details",
    async (name) => {
      const error = new Error("private network details");
      error.name = name;
      await expect(
        translateText(
          "hello",
          config,
          vi.fn<typeof fetch>().mockRejectedValue(error),
        ),
      ).rejects.toMatchObject({
        code:
          name === "TypeError"
            ? "TRANSLATION_NETWORK_ERROR"
            : "TRANSLATION_TIMEOUT",
      });
    },
  );
  it.each([
    [],
    {},
    [{}],
    fixture("en", ""),
    [{ ...fixture()[0], detectedLanguage: { language: "en", score: 2 } }],
    [{ ...fixture()[0], translations: [{ to: "zh-Hans", text: "爱" }] }],
  ])("rejects incomplete/wrong target output", (body) => {
    expect(() => parseTranslationResponse(body)).toThrow("不完整");
  });
  it("bounds provider output even without Content-Length", async () => {
    const send = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("a".repeat(65537)));
    await expect(translateText("hello", config, send)).rejects.toMatchObject({
      code: "TRANSLATION_INVALID_RESPONSE",
    });
  });
});
describe("translation rate limits", () => {
  it("limits ten requests per IP and resets after a minute", () => {
    let now = 0;
    const limit = createTranslationLimiter(() => now);
    for (let i = 0; i < 10; i++) limit("one", 1);
    expect(() => limit("one", 1)).toThrow("頻繁");
    expect(() => limit("two", 1)).not.toThrow();
    now = 60000;
    expect(() => limit("one", 1)).not.toThrow();
  });
  it("caps character consumption across IPs", () => {
    const limit = createTranslationLimiter(() => 0);
    for (let i = 0; i < 12; i++) limit(String(i), 500);
    expect(() => limit("other", 1)).toThrow("頻繁");
  });
  it("caps total calls from many IPs", () => {
    const limit = createTranslationLimiter(() => 0);
    for (let i = 0; i < 60; i++) limit(String(i), 1);
    expect(() => limit("other", 1)).toThrow("頻繁");
  });
});
function setup() {
  const translate = vi
    .fn<typeof translateText>()
    .mockResolvedValue(parseTranslationResponse(fixture()));
  const handler = createTranslationHandler({
    config: () => config,
    translate,
    limit: createTranslationLimiter(),
  });
  const call = async (
    body: unknown = { text: "I love you" },
    custom: Record<string, string> = {},
    method = "POST",
  ) => {
    let status = 0,
      text = "";
    const headers = new Map<string, string>();
    const res = {
      setHeader: (key: string, value: string) => headers.set(key, value),
      set statusCode(value: number) {
        status = value;
      },
      end: (value: string) => {
        text = value;
      },
    } as unknown as ServerResponse;
    await handler(
      {
        method,
        headers: {
          "content-type": "application/json",
          origin: config.origin,
          ...custom,
        },
        body,
        socket: { remoteAddress: "127.0.0.1" },
      } as ApiRequest,
      res,
    );
    return { status, body: JSON.parse(text), headers };
  };
  return { translate, call, handler };
}
describe("POST /api/translate", () => {
  it("is public but validates exact origin and JSON before contacting Azure", async () => {
    const { call, translate } = setup();
    expect((await call()).status).toBe(200);
    expect(
      (await call(undefined, { origin: "https://evil.example" })).status,
    ).toBe(403);
    expect((await call({ text: "" })).status).toBe(400);
    expect(
      (await call(undefined, { "content-type": "text/plain" })).status,
    ).toBe(415);
    expect(translate).toHaveBeenCalledTimes(1);
  });
  it("accepts POST only and returns no-store", async () => {
    const { call } = setup();
    const denied = await call({}, {}, "GET");
    expect(denied.status).toBe(405);
    expect(denied.headers.get("Allow")).toBe("POST");
    expect((await call()).headers.get("Cache-Control")).toBe("no-store");
  });
  it("rejects excessive payloads before contacting the provider", async () => {
    const { call, translate } = setup();
    expect((await call({ text: "a".repeat(9000) })).status).toBe(413);
    expect(translate).not.toHaveBeenCalled();
  });
  it("sets Retry-After when rate limited", async () => {
    const { call, translate } = setup();
    for (let i = 0; i < 10; i++) await call();
    const response = await call();
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("60");
    expect(translate).toHaveBeenCalledTimes(10);
  });
  it("releases concurrency slots after provider failure", async () => {
    const { call, translate } = setup();
    let reject!: (reason: unknown) => void,
      resolve!: (value: Awaited<ReturnType<typeof translateText>>) => void;
    translate
      .mockImplementationOnce(
        () =>
          new Promise((_, r) => {
            reject = r;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((r) => {
            resolve = r;
          }),
      );
    const first = call(),
      second = call();
    await new Promise<void>((r) => setImmediate(r));
    expect((await call()).status).toBe(429);
    reject(new Error("secret-provider-debug"));
    resolve(parseTranslationResponse(fixture()));
    await Promise.all([first, second]);
    expect((await call()).status).toBe(200);
  });
  it("handles actual HTTP JSON bodies without admin cookies", async () => {
    const { handler } = setup();
    const server = createServer((req, res) => void handler(req, res));
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    try {
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("port");
      const response = await fetch(
        `http://127.0.0.1:${address.port}/api/translate`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: config.origin,
          },
          body: JSON.stringify({ text: "I love you" }),
        },
      );
      expect(response.status).toBe(200);
      expect((await response.json()).targetLanguage).toBe("zh-Hant");
    } finally {
      server.closeAllConnections();
      await new Promise<void>((r, j) => server.close((e) => (e ? j(e) : r())));
    }
  });
});

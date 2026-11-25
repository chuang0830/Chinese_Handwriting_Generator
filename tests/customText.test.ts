import { afterEach, describe, expect, it, vi } from "vitest";
import { effectScope } from "vue";
import {
  artworkTextError,
  useCustomText,
} from "../src/composables/useCustomText";
import {
  requestTranslation,
  validateTranslation,
} from "../src/services/translation";
import type { TranslationResponse } from "../shared/translation";
import { countChineseCharacters } from "../shared/translation";
const result = (text = "我愛你"): TranslationResponse => ({
  translatedText: text,
  characterCount: countChineseCharacters(text),
  exceedsArtworkLimit: countChineseCharacters(text) > 20,
  warning: countChineseCharacters(text) > 20 ? "too long" : null,
  targetLanguage: "zh-Hant",
  detectedLanguage: { language: "en", score: 0.95 },
});
const scopes: ReturnType<typeof effectScope>[] = [];
function setup(
  translate = vi.fn<typeof requestTranslation>().mockResolvedValue(result()),
) {
  const scope = effectScope();
  scopes.push(scope);
  return { state: scope.run(() => useCustomText(translate))!, translate };
}
afterEach(() => {
  scopes.splice(0).forEach((s) => s.stop());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
describe("custom Chinese artwork", () => {
  it.each([
    ["I love you", "en", "我愛你"],
    ["Te necesito", "es", "我需要你"],
    ["お誕生日おめでとう", "ja", "生日快樂"],
    ["항상 행복하길 바라", "ko", "希望你一直幸福"],
    ["Prends soin de toi", "fr", "好好照顧自己"],
    ["愿你每天都快乐", "zh-Hans", "願你每天都快樂"],
  ])(
    "preserves original %s while handling a mocked translated result",
    async (source, language, chinese) => {
      const response = {
        ...result(chinese),
        detectedLanguage: { language, score: 0.3 },
      };
      const { state } = setup(vi.fn().mockResolvedValue(response));
      state.source.value = source;
      await state.run();
      expect(state.source.value).toBe(source);
      expect(state.draft.value).toBe(chinese);
      expect(state.detected.value).toEqual(response.detectedLanguage);
      expect(state.canApply.value).toBe(true);
    },
  );
  it("returns the accepted translation for immediate preview", async () => {
    const { state } = setup();
    state.source.value = "I love you";
    expect(await state.run()).toEqual(result());
    expect(state.canApply.value).toBe(true);
  });
  it("does not return a cancelled translation for automatic preview", async () => {
    let resolve!: (value: TranslationResponse) => void;
    const { state } = setup(
      vi.fn().mockImplementation(
        () =>
          new Promise<TranslationResponse>((done) => {
            resolve = done;
          }),
      ),
    );
    state.source.value = "I love you";
    const pending = state.run();
    state.cancel();
    resolve(result());
    expect(await pending).toBeUndefined();
    expect(state.draft.value).toBe("");
  });
  it.each(["", "   ", "abc", "我love你", "愛".repeat(21)])(
    "rejects invalid artwork %s",
    (text) => expect(artworkTextError(text)).toBeTruthy(),
  );
  it.each(["我愛你", "𠮷".repeat(20), "我\n愛你。"])(
    "accepts Chinese and preserves punctuation %s",
    (text) => expect(artworkTextError(text)).toBe(""),
  );
  it("limits source input to 100 code points", () => {
    const { state } = setup();
    state.source.value = "𠮷".repeat(100);
    expect(state.canTranslate.value).toBe(true);
    state.source.value += "a";
    expect(state.canTranslate.value).toBe(false);
  });
  it("keeps the original input and exposes a Chinese draft for confirmation", async () => {
    const { state } = setup();
    state.source.value = "I love you";
    await state.run();
    expect(state.source.value).toBe("I love you");
    expect(state.draft.value).toBe("我愛你");
    expect(state.canApply.value).toBe(true);
    expect(state.detected.value?.language).toBe("en");
  });
  it("never truncates long translations and requires editing before apply", async () => {
    const { state } = setup(
      vi
        .fn<typeof requestTranslation>()
        .mockResolvedValue(result("愛".repeat(21))),
    );
    state.source.value = "Love";
    await state.run();
    expect(state.draft.value).toHaveLength(21);
    expect(state.canApply.value).toBe(false);
    state.draft.value = "愛".repeat(20);
    expect(state.canApply.value).toBe(true);
  });
  it("preserves a previous draft on network failure and permits retry", async () => {
    const { state, translate } = setup();
    state.source.value = "Love";
    state.draft.value = "我愛你";
    translate.mockRejectedValueOnce(new Error("offline"));
    await state.run();
    expect(state.error.value).toBe("offline");
    expect(state.draft.value).toBe("我愛你");
    expect(state.loading.value).toBe(false);
    await state.run();
    expect(state.error.value).toBe("");
  });
  it("ignores old responses after source changes even when transport ignores abort", async () => {
    const resolves: ((r: TranslationResponse) => void)[] = [];
    const { state } = setup(
      vi
        .fn<typeof requestTranslation>()
        .mockImplementation(
          () => new Promise((resolve) => resolves.push(resolve)),
        ),
    );
    state.source.value = "Love";
    const old = state.run();
    state.source.value = "Miss";
    const newer = state.run();
    resolves[1]!(result("我想你"));
    await newer;
    resolves[0]!(result());
    await old;
    expect(state.draft.value).toBe("我想你");
    expect(state.translatedFrom.value).toBe("Miss");
  });
  it("does not overwrite Chinese edited while translation was in progress", async () => {
    let resolve!: (r: TranslationResponse) => void;
    const { state } = setup(
      vi.fn<typeof requestTranslation>().mockImplementation(
        () =>
          new Promise((r) => {
            resolve = r;
          }),
      ),
    );
    state.source.value = "Love";
    const pending = state.run();
    state.draft.value = "你好";
    resolve(result());
    await pending;
    expect(state.draft.value).toBe("你好");
    expect(state.loading.value).toBe(false);
  });
  it("blocks applying stale translations until translated again", async () => {
    const { state } = setup();
    state.source.value = "Love";
    await state.run();
    state.source.value = "Miss";
    expect(state.stale.value).toBe(true);
    expect(state.canApply.value).toBe(false);
    await state.run();
    expect(state.canApply.value).toBe(true);
  });
  it("cancels when leaving the editor or disposing its scope", async () => {
    let signal!: AbortSignal;
    const { state } = setup(
      vi.fn<typeof requestTranslation>().mockImplementation((_, s) => {
        signal = s;
        return new Promise(() => {});
      }),
    );
    state.source.value = "Love";
    void state.run();
    state.cancel();
    expect(signal.aborted).toBe(true);
    expect(state.loading.value).toBe(false);
  });
});
describe("browser translation client", () => {
  it("distinguishes an invalid success response from an offline connection", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("not json")));
    await expect(
      requestTranslation("Love", new AbortController().signal),
    ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
  });
  it("calls the local API without provider keys or admin credentials", async () => {
    const send = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify(result())));
    vi.stubGlobal("fetch", send);
    await requestTranslation("I love you", new AbortController().signal);
    expect(send).toHaveBeenCalledWith(
      "/api/translate",
      expect.objectContaining({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "I love you" }),
        cache: "no-store",
      }),
    );
  });
  it("does not send invalid input", async () => {
    const send = vi.fn();
    vi.stubGlobal("fetch", send);
    await expect(
      requestTranslation("a".repeat(101), new AbortController().signal),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    expect(send).not.toHaveBeenCalled();
  });
  it.each([
    null,
    {},
    result(""),
    { ...result(), characterCount: 99 },
    { ...result(), targetLanguage: "en" },
    { ...result(), exceedsArtworkLimit: true },
  ])("rejects malformed responses", (value) =>
    expect(() => validateTranslation(value)).toThrow(),
  );
  it("shows an understandable quota error without echoing server debug data", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: {
              code: "TRANSLATION_QUOTA_EXCEEDED",
              message: "private-debug",
            },
          }),
          { status: 503 },
        ),
      ),
    );
    await expect(
      requestTranslation("Love", new AbortController().signal),
    ).rejects.toThrow("allowance");
  });
  it("handles non-JSON platform errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("Bad gateway", { status: 502 })),
    );
    await expect(
      requestTranslation("Love", new AbortController().signal),
    ).rejects.toThrow("temporarily unavailable");
  });
});

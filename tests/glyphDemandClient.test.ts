import { afterEach, expect, it, vi } from "vitest";
import { recordGlyphDemand } from "../src/services/glyphDemand";
afterEach(() => vi.unstubAllGlobals());
it("sends unique Chinese characters without original sentences or translation input", async () => {
  const send = vi.fn<typeof fetch>().mockResolvedValue(new Response("{}"));
  vi.stubGlobal("fetch", send);
  await recordGlyphDemand("我愛我 𠮷，");
  expect(send).toHaveBeenCalledOnce();
  expect(send.mock.calls[0]![0]).toBe("/api/glyphs?view=demand");
  const body = JSON.parse(String(send.mock.calls[0]![1]?.body));
  expect(body.characters).toBe("我愛𠮷");
  expect(Object.keys(body).sort()).toEqual(["characters", "eventId"]);
});
it("does not track empty, non-Chinese or overlong previews", async () => {
  const send = vi.fn();
  vi.stubGlobal("fetch", send);
  await recordGlyphDemand("hello");
  await recordGlyphDemand("");
  await recordGlyphDemand(
    Array.from({ length: 21 }, (_, i) => String.fromCodePoint(0x4e00 + i)).join(
      "",
    ),
  );
  expect(send).not.toHaveBeenCalled();
});
it("uses the same operation ID on network retry so it cannot count twice", async () => {
  const send = vi
    .fn<typeof fetch>()
    .mockRejectedValueOnce(new TypeError("network"))
    .mockResolvedValueOnce(new Response("{}"));
  vi.stubGlobal("fetch", send);
  await recordGlyphDemand("愛");
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[0]![1]?.body).toBe(send.mock.calls[1]![1]?.body);
});
it("does not retry rate limits and does not claim success for unavailable storage", async () => {
  const send = vi
    .fn<typeof fetch>()
    .mockResolvedValue(new Response("{}", { status: 429 }));
  vi.stubGlobal("fetch", send);
  await expect(recordGlyphDemand("愛")).rejects.toThrow();
  expect(send).toHaveBeenCalledOnce();
});

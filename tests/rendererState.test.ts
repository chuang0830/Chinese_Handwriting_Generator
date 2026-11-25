import { effectScope, ref, reactive } from "vue";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { defaultSettings, type RenderResult } from "../src/types/handwriting";
const render = vi.hoisted(() => vi.fn());
const manifest = vi.hoisted(() => vi.fn());
vi.mock("../src/services/cloudGlyphLibrary", () => ({
  loadCloudManifest: manifest,
}));
beforeEach(() => {
  manifest
    .mockReset()
    .mockResolvedValue({ characters: ["我", "你"], entries: [] });
});
vi.mock("../src/utils/canvasRenderer", () => ({ renderHandwriting: render }));
import { useHandwritingRenderer } from "../src/composables/useHandwritingRenderer";
afterEach(() => {
  vi.unstubAllGlobals();
  render.mockReset();
});
it("ignores stale renders and clears downloadable results immediately", async () => {
  let frame: (() => void) | undefined;
  vi.stubGlobal("requestAnimationFrame", (callback: () => void) => {
    frame = callback;
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  const resolvers: ((result: RenderResult) => void)[] = [];
  render.mockImplementation(
    () => new Promise<RenderResult>((resolve) => resolvers.push(resolve)),
  );
  const scope = effectScope();
  const text = ref("我");
  const settings = reactive({ ...defaultSettings });
  const state = scope.run(() => useHandwritingRenderer(text, settings))!;
  await Promise.resolve();
  frame!();
  text.value = "你";
  await Promise.resolve();
  frame!();
  const old = { canvas: {} as HTMLCanvasElement, width: 10, height: 10 },
    latest = { ...old, width: 20 };
  resolvers[1]!(latest);
  await Promise.resolve();
  await Promise.resolve();
  expect(state.result.value).toBe(latest);
  resolvers[0]!(old);
  await Promise.resolve();
  expect(state.result.value).toBe(latest);
  settings.color = "#ffffff";
  expect(state.result.value).toBe(null);
  scope.stop();
});
it("does not render phrases with missing glyphs", async () => {
  vi.stubGlobal("requestAnimationFrame", vi.fn());
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  const scope = effectScope();
  const state = scope.run(() =>
    useHandwritingRenderer(ref("愛"), reactive({ ...defaultSettings })),
  )!;
  await Promise.resolve();
  expect(state.missing.value).toEqual(["愛"]);
  expect(state.loading.value).toBe(false);
  expect(render).not.toHaveBeenCalled();
  scope.stop();
});

it("shows loading for the index, reports failures and refreshes on retry", async () => {
  manifest.mockRejectedValueOnce(new Error("R2 offline"));
  vi.stubGlobal("requestAnimationFrame", vi.fn());
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  const scope = effectScope();
  const state = scope.run(() =>
    useHandwritingRenderer(ref("愛"), reactive({ ...defaultSettings })),
  )!;
  expect(state.loading.value).toBe(true);
  expect(state.result.value).toBeNull();
  await vi.waitFor(() => expect(state.error.value).toBe("R2 offline"));
  expect(state.loading.value).toBe(false);
  expect(state.missing.value).toEqual([]);
  state.retry();
  await vi.waitFor(() => expect(state.missing.value).toEqual(["愛"]));
  expect(manifest.mock.calls.at(-1)).toEqual([true, "愛"]);
  scope.stop();
});
it("does not let an old manifest overwrite the latest phrase state", async () => {
  const resolvers: ((value: unknown) => void)[] = [];
  manifest.mockImplementation(
    () => new Promise((resolve) => resolvers.push(resolve)),
  );
  vi.stubGlobal("requestAnimationFrame", vi.fn());
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  const scope = effectScope();
  const text = ref("愛");
  const state = scope.run(() =>
    useHandwritingRenderer(text, reactive({ ...defaultSettings })),
  )!;
  text.value = "你";
  resolvers[1]!({ characters: [], entries: [] });
  await Promise.resolve();
  expect(state.missing.value).toEqual(["你"]);
  resolvers[0]!({ characters: ["愛"], entries: [] });
  await Promise.resolve();
  expect(state.missing.value).toEqual(["你"]);
  scope.stop();
});
it("passes the chosen alt glyph to the renderer without changing layout settings", async () => {
  const glyph = (key: string, variant: number) => ({
    key,
    filename: key,
    character: "我",
    unicode: "6211",
    variant,
    url: `https://glyphs.example.com/${key}`,
    etag: null,
    lastModified: null,
    size: 1,
  });
  const standard = glyph("6211.png", 0),
    alt = glyph("6211_alt.png", 1);
  manifest.mockResolvedValue({
    characters: ["我"],
    entries: [
      {
        character: "我",
        unicode: "6211",
        defaultKey: standard.key,
        variants: [standard, alt],
      },
    ],
  });
  let frame: (() => void) | undefined;
  vi.stubGlobal("requestAnimationFrame", (callback: () => void) => {
    frame = callback;
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  render.mockResolvedValue({ canvas: {}, width: 960, height: 720 });
  const settings = reactive({ ...defaultSettings });
  const scope = effectScope();
  const state = scope.run(() => useHandwritingRenderer(ref("我"), settings))!;
  await Promise.resolve();
  frame!();
  state.selections.value = { 我: alt.key };
  expect(state.result.value).toBeNull();
  await Promise.resolve();
  frame!();
  expect(render.mock.calls.at(-1)![2].get("我").key).toBe(alt.key);
  expect(render.mock.calls.at(-1)![1]).toEqual(defaultSettings);
  scope.stop();
});
it("ignores a manifest that completes after the component has unmounted", async () => {
  let resolve: (value: unknown) => void = () => {};
  manifest.mockImplementation(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  const frame = vi.fn();
  vi.stubGlobal("requestAnimationFrame", frame);
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  const scope = effectScope();
  scope.run(() =>
    useHandwritingRenderer(ref("我"), reactive({ ...defaultSettings })),
  );
  scope.stop();
  resolve({ characters: ["我"], entries: [] });
  await Promise.resolve();
  expect(frame).not.toHaveBeenCalled();
});

it("clears artwork for empty custom text and ignores an older render", async () => {
  let frame: (() => void) | undefined;
  let finish!: (value: RenderResult) => void;
  vi.stubGlobal("requestAnimationFrame", (callback: () => void) => {
    frame = callback;
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  render.mockImplementation(
    () =>
      new Promise<RenderResult>((resolve) => {
        finish = resolve;
      }),
  );
  const scope = effectScope(),
    text = ref("我");
  const state = scope.run(() =>
    useHandwritingRenderer(text, reactive({ ...defaultSettings })),
  )!;
  await Promise.resolve();
  frame!();
  text.value = "";
  await Promise.resolve();
  finish({ canvas: {} as HTMLCanvasElement, width: 960, height: 720 });
  await Promise.resolve();
  await Promise.resolve();
  expect(state.result.value).toBeNull();
  expect(state.loading.value).toBe(false);
  expect(state.missing.value).toEqual([]);
  expect(render).toHaveBeenCalledTimes(1);
  scope.stop();
});

it("does not refetch on focus but refreshes after a library update and cleans up", async () => {
  const target = new EventTarget();
  vi.stubGlobal("window", target);
  vi.stubGlobal("requestAnimationFrame", vi.fn());
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  const scope = effectScope();
  scope.run(() =>
    useHandwritingRenderer(ref("愛"), reactive({ ...defaultSettings })),
  );
  await Promise.resolve();
  target.dispatchEvent(new Event("focus"));
  expect(manifest).toHaveBeenCalledTimes(1);
  target.dispatchEvent(new Event("glyph-library-updated"));
  expect(manifest).toHaveBeenCalledTimes(2);
  expect(manifest.mock.calls.at(-1)).toEqual([true, "愛"]);
  scope.stop();
  target.dispatchEvent(new Event("glyph-library-updated"));
  expect(manifest).toHaveBeenCalledTimes(2);
});

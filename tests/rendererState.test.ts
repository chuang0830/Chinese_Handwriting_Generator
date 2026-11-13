import { effectScope, ref, reactive } from "vue";
import { afterEach, expect, it, vi } from "vitest";
import { defaultSettings, type RenderResult } from "../src/types/handwriting";
const render = vi.hoisted(() => vi.fn());
vi.mock("virtual:glyph-manifest", () => ({ default: ["我", "你"] }));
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
  frame!();
  text.value = "你";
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
it("does not render phrases with missing glyphs", () => {
  vi.stubGlobal("requestAnimationFrame", vi.fn());
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  const scope = effectScope();
  const state = scope.run(() =>
    useHandwritingRenderer(ref("愛"), reactive({ ...defaultSettings })),
  )!;
  expect(state.missing.value).toEqual(["愛"]);
  expect(state.loading.value).toBe(false);
  expect(render).not.toHaveBeenCalled();
  scope.stop();
});

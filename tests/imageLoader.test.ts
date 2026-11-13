import { afterEach, expect, it, vi } from "vitest";
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});
it("shares in-flight requests and cached successful glyphs", async () => {
  let requests = 0;
  vi.stubGlobal(
    "Image",
    class {
      naturalWidth = 1;
      naturalHeight = 1;
      onload: (() => void) | null = null;
      set src(_value: string) {
        requests++;
        queueMicrotask(() => this.onload?.());
      }
    },
  );
  vi.stubGlobal("document", {
    createElement: () => ({
      getContext: () => ({
        drawImage: vi.fn(),
        getImageData: () => ({ data: new Uint8ClampedArray([0, 0, 0, 128]) }),
      }),
    }),
  });
  const { loadGlyph } = await import("../src/utils/imageLoader");
  const first = loadGlyph("我");
  const second = loadGlyph("我");
  expect(first).toBe(second);
  expect((await first).bounds).toEqual({ x: 0, y: 0, width: 1, height: 1 });
  await loadGlyph("我");
  expect(requests).toBe(1);
});
it("evicts failures so retry makes a new request", async () => {
  let requests = 0;
  vi.stubGlobal(
    "Image",
    class {
      onerror: (() => void) | null = null;
      set src(_value: string) {
        requests++;
        queueMicrotask(() => this.onerror?.());
      }
    },
  );
  const { loadGlyph } = await import("../src/utils/imageLoader");
  await expect(loadGlyph("愛")).rejects.toThrow("Could not load");
  await expect(loadGlyph("愛")).rejects.toThrow("Could not load");
  expect(requests).toBe(2);
});

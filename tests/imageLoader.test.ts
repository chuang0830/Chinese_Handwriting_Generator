import type { CloudGlyph } from "../shared/cloudGlyph";
const source = (character: string): CloudGlyph => ({
  key: `${character.codePointAt(0)!.toString(16).toUpperCase()}.png`,
  filename: `${character.codePointAt(0)!.toString(16).toUpperCase()}.png`,
  character,
  unicode: character.codePointAt(0)!.toString(16).toUpperCase(),
  variant: 0,
  url: `https://glyphs.example.com/${character.codePointAt(0)!.toString(16).toUpperCase()}.png`,
  etag: "v1",
  lastModified: null,
  size: 1,
});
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
  const first = loadGlyph("我", source("我"));
  const second = loadGlyph("我", source("我"));
  expect(first).toBe(second);
  expect((await first).bounds).toEqual({ x: 0, y: 0, width: 1, height: 1 });
  await loadGlyph("我", source("我"));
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
  await expect(loadGlyph("愛", source("愛"))).rejects.toThrow("Could not load");
  await expect(loadGlyph("愛", source("愛"))).rejects.toThrow("Could not load");
  expect(requests).toBe(2);
});

it("sets anonymous CORS before assigning the versioned source URL", async () => {
  const observations: string[] = [];
  vi.stubGlobal(
    "Image",
    class {
      onerror: (() => void) | null = null;
      set crossOrigin(value: string) {
        observations.push(value);
      }
      set src(value: string) {
        observations.push(value);
        queueMicrotask(() => this.onerror?.());
      }
    },
  );
  const { loadGlyph } = await import("../src/utils/imageLoader");
  await expect(loadGlyph("我", source("我"))).rejects.toThrow();
  expect(observations[0]).toBe("anonymous");
  expect(observations[1]).toContain("https://glyphs.example.com/6211.png?v=v1");
});
it("separates variants and overwritten image versions in the image cache", async () => {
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
  const glyph = source("我");
  await loadGlyph("我", glyph);
  await loadGlyph("我", {
    ...glyph,
    key: "6211_alt.png",
    url: "https://glyphs.example.com/6211_alt.png",
  });
  await loadGlyph("我", { ...glyph, etag: "v2" });
  expect(requests).toBe(3);
});
it("reports a CORS pixel-read failure instead of allowing a broken PNG export", async () => {
  vi.stubGlobal(
    "Image",
    class {
      naturalWidth = 1;
      naturalHeight = 1;
      onload: (() => void) | null = null;
      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    },
  );
  vi.stubGlobal("document", {
    createElement: () => ({
      getContext: () => ({
        drawImage: vi.fn(),
        getImageData: () => {
          throw new DOMException("tainted", "SecurityError");
        },
      }),
    }),
  });
  const { loadGlyph } = await import("../src/utils/imageLoader");
  await expect(loadGlyph("我", source("我"))).rejects.toThrow("R2 CORS");
});

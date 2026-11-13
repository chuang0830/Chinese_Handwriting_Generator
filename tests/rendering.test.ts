import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultSettings } from "../src/types/handwriting";
const load = vi.hoisted(() => vi.fn());
vi.mock("../src/utils/imageLoader", () => ({ loadGlyph: load }));
import { renderHandwriting } from "../src/utils/canvasRenderer";
import { downloadCanvas } from "../src/utils/download";
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  load.mockReset();
});
describe("Canvas composition", () => {
  function setup() {
    const contexts: Record<string, ReturnType<typeof vi.fn>>[] = [];
    const canvases: unknown[] = [];
    vi.stubGlobal("document", {
      createElement: vi.fn(() => {
        const context = {
          scale: vi.fn(),
          fillRect: vi.fn(),
          clearRect: vi.fn(),
          drawImage: vi.fn(),
        };
        contexts.push(context);
        const canvas = { width: 0, height: 0, getContext: () => context };
        canvases.push(canvas);
        return canvas;
      }),
    });
    load.mockResolvedValue({
      image: { naturalWidth: 512, naturalHeight: 640 },
      bounds: { x: 5, y: 10, width: 100, height: 200 },
    });
    return { contexts, canvases };
  }
  it("loads repeated glyphs once, preserves aspect ratio, and recolors using alpha", async () => {
    const { contexts } = setup();
    const result = await renderHandwriting("我我", defaultSettings);
    expect(load).toHaveBeenCalledTimes(1);
    expect(result.width).toBe(960);
    expect(result.height).toBe(720);
    expect(contexts[0]!.fillRect).not.toHaveBeenCalled();
    const draw = contexts[1]!.drawImage!.mock.calls[0]!;
    expect(draw.slice(0, 5)).toEqual([
      { naturalWidth: 512, naturalHeight: 640 },
      0,
      0,
      512,
      640,
    ]);
    expect(draw[5]).toBeCloseTo((320 - (512 / 640) * 320) / 2);
    expect(draw[6]).toBe(0);
    expect(draw[7]).toBeCloseTo((512 / 640) * 320);
    expect(draw[8]).toBe(320);
    expect(contexts[1]!.globalCompositeOperation).toBe("source-in");
    expect(contexts[0]!.drawImage).toHaveBeenCalledTimes(2);
  });
  it("uses the same scale for equal canvases with different ink bounds", async () => {
    const { contexts } = setup();
    const image = { naturalWidth: 512, naturalHeight: 640 };
    load
      .mockResolvedValueOnce({
        image,
        bounds: { x: 100, y: 100, width: 200, height: 200 },
      })
      .mockResolvedValueOnce({
        image,
        bounds: { x: 20, y: 30, width: 400, height: 450 },
      });
    await renderHandwriting("我愛", defaultSettings);
    const draws = contexts[1]!.drawImage!.mock.calls;
    expect(draws).toHaveLength(2);
    expect(draws[0]!.slice(0, 5)).toEqual([image, 0, 0, 512, 640]);
    expect(draws[1]).toEqual(draws[0]);
  });
  it("preserves full rectangular source canvases without cropping or stretching", async () => {
    const { contexts } = setup();
    const image = { naturalWidth: 256, naturalHeight: 512 };
    load.mockResolvedValue({
      image,
      bounds: { x: 50, y: 50, width: 100, height: 200 },
    });
    await renderHandwriting("我", defaultSettings);
    const draw = contexts[1]!.drawImage!.mock.calls[0]!;
    expect(draw.slice(0, 5)).toEqual([image, 0, 0, 256, 512]);
    expect(draw[7] / draw[8]).toBeCloseTo(256 / 512);
    expect(draw[8]).toBe(320);
  });
  it("preserves edge pixels even for small source images", async () => {
    const { contexts } = setup();
    const image = { naturalWidth: 20, naturalHeight: 10 };
    load.mockResolvedValue({
      image,
      bounds: { x: 0, y: 0, width: 20, height: 10 },
    });
    await renderHandwriting("我", defaultSettings);
    expect(contexts[1]!.drawImage!.mock.calls[0]!.slice(0, 5)).toEqual([
      image,
      0,
      0,
      20,
      10,
    ]);
  });
  it("increases glyph size while keeping the canvas dimensions fixed", async () => {
    const { contexts } = setup();
    const small = await renderHandwriting("我", {
      ...defaultSettings,
      fontSize: 80,
    });
    const large = await renderHandwriting("我", {
      ...defaultSettings,
      fontSize: 160,
    });
    expect(large.width).toBe(small.width);
    expect(large.height).toBe(small.height);
    expect(contexts[3]!.drawImage!.mock.calls[0]![8]).toBe(
      contexts[1]!.drawImage!.mock.calls[0]![8] * 2,
    );
  });
  it("fills the solid background before drawing", async () => {
    const { contexts } = setup();
    await renderHandwriting("我", {
      ...defaultSettings,
      backgroundColor: "#ffffff",
    });
    expect(contexts[0]!.fillRect).toHaveBeenCalledWith(0, 0, 480, 360);
  });
  it("propagates image failures to prevent partial exports", async () => {
    setup();
    load.mockRejectedValue(new Error("Image failed"));
    await expect(renderHandwriting("我", defaultSettings)).rejects.toThrow(
      "Image failed",
    );
  });
  it("handles unavailable Canvas", async () => {
    vi.stubGlobal("document", {
      createElement: () => ({ getContext: () => null }),
    });
    load.mockResolvedValue({
      image: { naturalWidth: 512, naturalHeight: 640 },
      bounds: { x: 0, y: 0, width: 512, height: 640 },
    });
    await expect(renderHandwriting("我", defaultSettings)).rejects.toThrow(
      "Canvas is unavailable",
    );
  });
});
it("rejects a failed PNG export", async () => {
  const canvas = {
    toBlob: (callback: BlobCallback) => callback(null),
  } as HTMLCanvasElement;
  await expect(downloadCanvas(canvas, "love-001")).rejects.toThrow(
    "PNG export failed",
  );
});

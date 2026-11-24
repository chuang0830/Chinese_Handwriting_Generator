import { describe, it, expect, vi, beforeAll } from "vitest";
import { initializeCanvas, writePsd, type Layer } from "ag-psd";
import JSZip from "jszip";
import { readFileSync } from "node:fs";
import { parse, compileScript, compileTemplate } from "vue/compiler-sfc";
import {
  analyzeLayers,
  toUnicodeFilename,
  validCharacter,
} from "../src/dev/upload-analyze/unicodeNaming";
import {
  decodeLayer,
  flattenLayers,
  isBlank,
  hasVisiblePixels,
  isWhiteBackground,
  parseDocument,
} from "../src/dev/upload-analyze/psdParser";
import {
  exportCandidates,
  createZip,
  mappingCsv,
  downloadBlob,
} from "../src/dev/upload-analyze/zipExporter";
import { paintLayer } from "../src/dev/upload-analyze/layerExporter";
import type { ImportLayer } from "../src/types/glyphImport";
class TestImageData {
  data: Uint8ClampedArray;
  width: number;
  height: number;
  constructor(
    data: Uint8ClampedArray | number,
    width: number,
    height?: number,
  ) {
    if (typeof data === "number") {
      this.width = data;
      this.height = width;
      this.data = new Uint8ClampedArray(data * width * 4);
    } else {
      this.data = data;
      this.width = width;
      this.height = height!;
    }
  }
}
beforeAll(() => {
  vi.stubGlobal("ImageData", TestImageData);
  initializeCanvas(
    () => {
      throw new Error("Unexpected canvas");
    },
    (w, h) => new TestImageData(w, h) as ImageData,
  );
});
const pixels = (alpha = 255) => ({
  width: 2,
  height: 1,
  data: new Uint8ClampedArray([12, 34, 56, alpha, 0, 0, 0, 0]),
});
const row = (
  id: number,
  name = "真",
  extra: Partial<ImportLayer> = {},
): ImportLayer => ({
  id,
  order: id + 1,
  originalName: name,
  character: name,
  groupPath: "",
  hidden: false,
  left: 0,
  top: 0,
  width: 2,
  height: 1,
  selected: true,
  excluded: false,
  ...extra,
});
const fixture = (
  width = 512,
  height = 640,
  children: Layer[] = [{ name: "愛", left: 11, top: 23, imageData: pixels() }],
) => writePsd({ width, height, children });
describe("Unicode and deterministic naming", () => {
  it.each([
    ["愛", "611B.png"],
    ["𠀀", "20000.png"],
    ["〇", "3007.png"],
  ])("names %s", (char, name) => expect(toUnicodeFilename(char)).toBe(name));
  it.each(["", " ", "愛你", "A", "1", "😀", "\ud800"])(
    "rejects %j",
    (value) => {
      expect(validCharacter(value)).toBe(false);
      expect(() => toUnicodeFilename(value)).toThrow();
    },
  );
  it("retains all duplicates and ignores checkbox changes", () => {
    const source = [row(0), row(1, "真", { selected: false }), row(2)];
    expect(analyzeLayers(source).map((l) => l.filename)).toEqual([
      "771F.png",
      "771F_alt.png",
      "771F_alt2.png",
    ]);
    expect(analyzeLayers(source).every((l) => l.duplicate)).toBe(true);
    source[0]!.character = "愛";
    expect(analyzeLayers(source).map((l) => l.filename)).toEqual([
      "611B.png",
      "771F.png",
      "771F_alt.png",
    ]);
    source[1]!.excluded = true;
    expect(analyzeLayers(source)[2]!.filename).toBe("771F.png");
  });
});
describe("PSD parsing and original geometry", () => {
  it("reads real encoded PSD names, coordinates and pixel transparency", () => {
    const doc = parseDocument(fixture());
    expect([doc.width, doc.height]).toEqual([512, 640]);
    const layer = doc.layers[0]!;
    expect(layer.metadata.originalName).toBe("愛");
    expect([layer.metadata.left, layer.metadata.top]).toEqual([11, 23]);
    const decoded = decodeLayer(layer)!;
    expect([...decoded.data]).toEqual([...pixels().data]);
    expect(isBlank(decoded)).toBe(false);
  });
  it.each([
    [1024, 1280],
    [23, 37],
  ])("preserves %i × %i canvas", (w, h) => {
    const doc = parseDocument(fixture(w, h));
    expect([doc.width, doc.height]).toEqual([w, h]);
  });
  it("flattens nested groups and inherits hidden state, opacity, absolute coordinates", () => {
    const result = flattenLayers([
      {
        name: "組",
        hidden: true,
        opacity: 0.5,
        children: [
          {
            name: "子",
            children: [
              { name: "你", left: 30, top: 40, right: 32, bottom: 41 },
            ],
          },
        ],
      },
    ]);
    expect(result).toHaveLength(3);
    expect(result[0]!.metadata.skipped).toBe("群組容器");
    expect(result[2]!.metadata).toMatchObject({
      groupPath: "組 / 子",
      hidden: true,
      selected: false,
      left: 30,
      top: 40,
    });
    expect(result[2]!.opacity).toBe(0.5);
  });
  it("detects blank layers and exact full white backgrounds", () => {
    expect(isBlank(pixels(0))).toBe(true);
    const p = {
      width: 1,
      height: 1,
      data: new Uint8ClampedArray([255, 255, 255, 255]),
    };
    const layer = flattenLayers([
      { name: "愛", left: 0, top: 0, right: 1, bottom: 1 },
    ])[0]!;
    expect(isWhiteBackground(p, layer, 1, 1)).toBe(true);
    expect(isWhiteBackground(p, layer, 512, 640)).toBe(false);
  });
  it("rejects unsupported effects per layer while other layers still decode", () => {
    const doc = parseDocument(fixture());
    doc.layers[0]!.source.clipping = true;
    expect(() => decodeLayer(doc.layers[0]!)).toThrow("點陣化");
    const healthy = parseDocument(fixture()).layers[0]!;
    expect(decodeLayer(healthy)?.width).toBe(2);
  });
  it("paints at original coordinates without scaling and preserves alpha", () => {
    const layer = flattenLayers([
      { left: -3, top: 17, right: -1, bottom: 18 },
    ])[0]!;
    const putImageData = vi.fn();
    paintLayer(
      { putImageData } as unknown as OffscreenCanvasRenderingContext2D,
      pixels(128),
      layer,
    );
    expect(putImageData.mock.calls[0]!.slice(1)).toEqual([-3, 17]);
    expect([...putImageData.mock.calls[0]![0].data]).toEqual([
      ...pixels(128).data,
    ]);
  });
  it("rejects corrupted, oversize and unsupported headers", () => {
    expect(() => parseDocument(new ArrayBuffer(1))).toThrow();
    const data = fixture();
    new DataView(data).setUint16(22, 16);
    expect(() => parseDocument(data)).toThrow("8-bit");
    const large = fixture();
    new DataView(large).setUint32(18, 9000);
    expect(() => parseDocument(large)).toThrow("畫布過大");
  });
});
describe("PNG and ZIP exports", () => {
  it("selected only uses checkboxes; all includes hidden and duplicate alternates", async () => {
    const rows = analyzeLayers([
      row(0),
      row(1, "真", { selected: false, hidden: true }),
      row(2, "Layer 1", { excluded: true }),
    ]);
    expect(exportCandidates(rows, "selected")).toHaveLength(1);
    expect(exportCandidates(rows, "all")).toHaveLength(2);
    const getPng = vi.fn(async () => new Blob(["PNG"], { type: "image/png" }));
    const result = await createZip(exportCandidates(rows, "all"), getPng);
    const zip = await JSZip.loadAsync(await result.blob.arrayBuffer());
    expect(Object.keys(zip.files).sort()).toEqual([
      "glyph_mapping.csv",
      "glyphs/",
      "glyphs/771F.png",
      "glyphs/771F_alt.png",
    ]);
    const csv = await zip.file("glyph_mapping.csv")!.async("string");
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain('"真","771F_alt.png","Exported"');
  });
  it("blocks unconfirmed all/selected exports until fixed or excluded", () => {
    const rows = analyzeLayers([row(0, "Layer 1"), row(1)]);
    expect(() => exportCandidates(rows, "all")).toThrow("Layer 1");
    expect(
      exportCandidates(
        analyzeLayers([row(0, "Layer 1", { excluded: true }), row(1)]),
        "all",
      ),
    ).toHaveLength(1);
    expect(() => exportCandidates(rows, "selected")).toThrow("修正");
    expect(() =>
      exportCandidates(
        analyzeLayers([row(0, "Layer 1", { selected: false }), row(1)]),
        "selected",
      ),
    ).not.toThrow();
    expect(() => exportCandidates([], "all")).toThrow("沒有");
  });
  it("keeps successful layers when one PNG fails and records failure", async () => {
    const rows = analyzeLayers([row(0), row(1)]);
    const result = await createZip(rows, async (id) => {
      if (id === 0) throw new Error("壞圖層");
      return new Blob(["PNG"]);
    });
    expect(result.failures.get(0)).toBe("壞圖層");
    const zip = await JSZip.loadAsync(await result.blob.arrayBuffer());
    expect(zip.file("glyphs/771F_alt.png")).not.toBeNull();
    expect(await zip.file("glyph_mapping.csv")!.async("string")).toContain(
      "Error: 壞圖層",
    );
  });
  it("escapes CSV quotes, newlines and spreadsheet formulas", () => {
    expect(
      mappingCsv(
        analyzeLayers([row(0, '=SUM(1,2)\n"字"', { character: "我" })]),
      ),
    ).toContain('"\'=SUM(1,2)\n""字"""');
  });
  it("downloads a single PNG without a ZIP", () => {
    const click = vi.fn(),
      remove = vi.fn(),
      append = vi.fn();
    const anchor = { click, remove, href: "", download: "" };
    vi.stubGlobal("document", {
      createElement: () => anchor,
      body: { append },
    });
    vi.stubGlobal("window", { setTimeout: (fn: () => void) => fn() });
    const create = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:png");
    const revoke = vi
      .spyOn(URL, "revokeObjectURL")
      .mockImplementation(() => {});
    downloadBlob(new Blob(["PNG"]), "611B.png");
    expect(anchor.download).toBe("611B.png");
    expect(click).toHaveBeenCalledOnce();
    expect(revoke).toHaveBeenCalledWith("blob:png");
    create.mockRestore();
    revoke.mockRestore();
  });
});
it.each([
  "UploadAnalyze",
  "upload-analyze/PsdUploader",
  "upload-analyze/LayerPreviewCard",
])("compiles developer component %s", (name) => {
  const { descriptor, errors } = parse(
    readFileSync(`src/dev/${name}.vue`, "utf8"),
  );
  expect(errors).toEqual([]);
  const script = compileScript(descriptor, { id: name });
  expect(
    compileTemplate({
      source: descriptor.template!.content,
      filename: name,
      id: name,
      compilerOptions: {
        bindingMetadata: script.bindings,
        expressionPlugins: ["typescript"],
      },
    }).errors,
  ).toEqual([]);
});

it("handles the complete Worker parse → thumbnail → full-canvas PNG flow", async () => {
  const replies: import("../src/types/glyphImport").WorkerReply[] = [];
  const canvases: { width: number; height: number; put: unknown[][] }[] = [];
  class Canvas {
    put: unknown[][] = [];
    constructor(
      public width: number,
      public height: number,
    ) {
      canvases.push(this);
    }
    getContext() {
      return {
        putImageData: (...args: unknown[]) => this.put.push(args),
        drawImage: vi.fn(),
        globalAlpha: 1,
      };
    }
    async convertToBlob() {
      return new Blob(
        [JSON.stringify({ width: this.width, height: this.height })],
        { type: "image/png" },
      );
    }
  }
  const scope = {
    postMessage: (reply: import("../src/types/glyphImport").WorkerReply) =>
      replies.push(reply),
    onmessage: undefined as unknown as (event: {
      data: unknown;
    }) => Promise<void>,
  };
  vi.stubGlobal("self", scope);
  vi.stubGlobal("OffscreenCanvas", Canvas);
  await import("../src/dev/upload-analyze/psd.worker");
  const buffer = fixture(512, 640, [
    {
      name: "組",
      hidden: true,
      children: [
        { name: "𠀀", left: 11, top: 23, imageData: pixels() },
        { name: "Layer 1", left: 0, top: 0, imageData: pixels(0) },
      ],
    },
  ]);
  await scope.onmessage({ data: { type: "parse", buffer } });
  expect(replies.filter((r) => r.type === "layer")).toHaveLength(3);
  expect(replies).toContainEqual({ type: "done", width: 512, height: 640 });
  const child = replies.find(
    (r) => r.type === "layer" && r.layer.originalName === "𠀀",
  );
  expect(child?.type === "layer" && child.layer).toMatchObject({
    hidden: true,
    selected: false,
    left: 11,
    top: 23,
  });
  const blank = replies.find(
    (r) => r.type === "layer" && r.layer.originalName === "Layer 1",
  );
  expect(blank?.type === "layer" && blank.layer.skipped).toBe("空白圖層");
  await scope.onmessage({ data: { type: "png", id: 1, requestId: 9 } });
  const png = replies.find((r) => r.type === "png");
  expect(png?.type === "png" && png.blob?.type).toBe("image/png");
  if (png?.type === "png")
    expect(JSON.parse(await png.blob!.text())).toEqual({
      width: 512,
      height: 640,
    });
  expect(canvases.at(-1)!.put[0]!.slice(1)).toEqual([11, 23]);
});

it("skips pixels entirely outside the document instead of exporting an empty PNG", () => {
  const layer = flattenLayers([
    { left: 600, top: 0, right: 602, bottom: 1 },
  ])[0]!;
  expect(hasVisiblePixels(pixels(), layer, 512, 640)).toBe(false);
  layer.metadata.left = 511;
  expect(hasVisiblePixels(pixels(), layer, 512, 640)).toBe(true);
});
it("propagates unsupported group rendering to children", () => {
  const result = flattenLayers([
    {
      name: "組",
      clipping: true,
      children: [{ name: "我", left: 0, top: 0, right: 2, bottom: 1 }],
    },
  ]);
  expect(() => decodeLayer(result[1]!)).toThrow("上層群組");
});
it("refuses colliding ZIP names", async () => {
  const rows = analyzeLayers([row(0), row(1)]);
  rows[1]!.filename = rows[0]!.filename;
  await expect(createZip(rows, async () => new Blob(["PNG"]))).rejects.toThrow(
    "重複",
  );
});

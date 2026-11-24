import { describe, it, expect, vi } from "vitest";
import type { ServerResponse } from "node:http";
import { PNG } from "pngjs";
import type { GlyphWriter } from "../server/admin/glyphWrites";
import {
  createGlyphBatchHandler,
  MAX_BATCH_BODY,
} from "../server/admin/glyphBatch";
import type { ApiRequest } from "../server/admin/request";
import { CloudStorageError } from "../server/errors";
import {
  cloudTargets,
  cloudUploadCandidates,
  suggestCloudNames,
} from "../src/dev/upload-analyze/cloudNaming";
import { analyzeLayers } from "../src/dev/upload-analyze/unicodeNaming";
import type { ImportLayer } from "../src/types/glyphImport";
import type { CloudGlyph } from "../shared/cloudGlyph";
import { parseCloudGlyphKey } from "../shared/glyphFilename";
function layer(id: number, character = "愛", extra: Partial<ImportLayer> = {}) {
  return {
    id,
    order: id,
    originalName: character,
    character,
    groupPath: "",
    hidden: false,
    left: 15,
    top: 20,
    width: 100,
    height: 120,
    selected: true,
    excluded: false,
    ...extra,
  };
}
function glyph(key: string): CloudGlyph {
  return {
    ...parseCloudGlyphKey(key)!,
    url: `https://example.com/${key}`,
    etag: '"abc"',
    size: 10,
    lastModified: null,
  };
}
const image = new PNG({ width: 2, height: 3 });
image.data[3] = 255;
const png = PNG.sync.write(image);
function item(id = 1, filename = "611B.png") {
  return {
    id,
    character: "愛",
    filename,
    key: filename,
    overwrite: false,
    pngBase64: png.toString("base64"),
  };
}
function setup(authorize = vi.fn()) {
  const writer = {
    put: vi.fn<GlyphWriter["put"]>(async () => {}),
    remove: vi.fn(async () => {}),
    reindex: vi.fn(async () => {}),
    download: vi.fn(async () => ({ bytes: png, contentType: "image/png" })),
  };
  const handler = createGlyphBatchHandler({ authorize, writer: () => writer });
  async function call(items: unknown, method = "POST") {
    let status = 0,
      text = "";
    const response = {
      setHeader: vi.fn(),
      set statusCode(value: number) {
        status = value;
      },
      end: (value: string) => {
        text = value;
      },
    } as unknown as ServerResponse;
    const request = {
      method,
      headers: { "content-type": "application/json" },
      body: { items },
    } as unknown as ApiRequest;
    await handler(request, response);
    return { status, body: JSON.parse(text) };
  }
  return { writer, call, authorize };
}
describe("cloud upload naming", () => {
  it("uploads valid layers without blocking on unconfirmed or excluded layers", () => {
    const layers = analyzeLayers([
      layer(1, "圖層1"),
      layer(2),
      layer(3, "你", { excluded: true }),
      layer(4, "真", { error: "解碼失敗" }),
    ]);
    expect(cloudUploadCandidates(layers).map((l) => l.id)).toEqual([2]);
  });
  it("flags a cloud character as duplicate even when a free alt is suggested", () => {
    const layers = analyzeLayers([layer(1)]),
      cloud = [glyph("611B.png")];
    const drafts = suggestCloudNames(layers, cloud);
    expect(cloudTargets(layers, cloud, drafts)[0]).toMatchObject({
      filename: "611B_alt.png",
      duplicate: true,
      error: undefined,
    });
  });
  it("excluding and restoring a layer removes and restores batch conflicts", () => {
    const drafts = {
      1: { filename: "611B.png", overwrite: false },
      2: { filename: "611B.png", overwrite: false },
    };
    const active = analyzeLayers([layer(1), layer(2)]);
    expect(cloudTargets(active, [], drafts)[0]?.error).toBeTruthy();
    const excluded = analyzeLayers([
      layer(1),
      layer(2, "愛", { excluded: true }),
    ]);
    expect(cloudTargets(excluded, [], drafts)[0]).toMatchObject({
      duplicate: false,
      error: undefined,
    });
    expect(cloudTargets(active, [], drafts)[0]?.duplicate).toBe(true);
  });
  it("reserves cloud and same-PSD names, filling the next free alt", () => {
    const layers = analyzeLayers([layer(1), layer(2)]);
    expect(
      Object.values(
        suggestCloudNames(layers, [glyph("611B.png"), glyph("611B_alt2.png")]),
      ).map((d) => d.filename),
    ).toEqual(["611B_alt.png", "611B_alt3.png"]);
  });
  it("supports supplementary characters", () => {
    const layers = analyzeLayers([layer(1, "𠮷")]);
    expect(suggestCloudNames(layers, [])[1]?.filename).toBe("20BB7.png");
  });
  it("preserves explicit names across refreshes", () => {
    const layers = analyzeLayers([layer(1)]),
      previous = { 1: { filename: "611B_alt8.png", overwrite: false } };
    expect(suggestCloudNames(layers, [glyph("611B.png")], previous)).toEqual(
      previous,
    );
  });
  it("ignores excluded and invalid layers", () => {
    expect(
      suggestCloudNames(
        analyzeLayers([
          layer(1, "Layer 1"),
          layer(2, "愛", { excluded: true }),
        ]),
        [],
      ),
    ).toEqual({});
  });
  it.each([
    "611b.png",
    "611B_alt1.png",
    "4F60.png",
    "glyphs/611B.png",
    "../611B.png",
  ])("rejects manual filename %s", (filename) => {
    expect(
      cloudTargets(analyzeLayers([layer(1)]), [], {
        1: { filename, overwrite: false },
      })[0]?.error,
    ).toBeTruthy();
  });
  it("blocks same-batch duplicates even if only one is selected", () => {
    const layers = analyzeLayers([
      layer(1),
      layer(2, "愛", { selected: false }),
    ]);
    expect(
      cloudTargets(layers, [], {
        1: { filename: "611B.png", overwrite: false },
        2: { filename: "611B.png", overwrite: false },
      }).every((t) => t.error),
    ).toBe(true);
  });
  it("requires explicit overwrite with cloud ETag and retains cloud prefix", () => {
    const layers = analyzeLayers([layer(1)]),
      cloud = [glyph("glyphs/611B.png")];
    expect(
      cloudTargets(layers, cloud, {
        1: { filename: "611B.png", overwrite: false },
      })[0]?.error,
    ).toBeTruthy();
    expect(
      cloudTargets(layers, cloud, {
        1: { filename: "611B.png", overwrite: true },
      })[0],
    ).toMatchObject({
      key: "glyphs/611B.png",
      overwrite: true,
      error: undefined,
    });
  });
  it("blocks ambiguous cloud namespaces", () => {
    expect(
      cloudTargets(
        analyzeLayers([layer(1)]),
        [glyph("611B.png"), glyph("glyphs/611B.png")],
        { 1: { filename: "611B.png", overwrite: true } },
      )[0]?.error,
    ).toContain("多個");
  });
});
describe("protected batch API", () => {
  it("requires authorization before any image processing", async () => {
    const { call, writer } = setup(
      vi.fn(() => {
        throw new CloudStorageError("UNAUTHORIZED", "login", 401);
      }),
    );
    expect((await call([item()])).status).toBe(401);
    expect(writer.put).not.toHaveBeenCalled();
  });
  it("rejects unsupported methods", async () => {
    expect((await setup().call([item()], "GET")).status).toBe(405);
  });
  it("saves original PNG bytes and validates mutation authorization", async () => {
    const { call, writer, authorize } = setup();
    const result = await call([item()]);
    expect(result.body.results[0].status).toBe("success");
    expect(authorize).toHaveBeenCalledWith(expect.anything(), true);
    expect(writer.put).toHaveBeenCalledWith("611B.png", png, undefined);
    const decoded = PNG.sync.read(writer.put.mock.calls[0]![1]!);
    expect([decoded.width, decoded.height]).toEqual([2, 3]);
    expect(decoded.data[7]).toBe(0);
  });
  it("blocks duplicates before writing anything", async () => {
    const { call, writer } = setup();
    expect((await call([item(1), item(2)])).status).toBe(400);
    expect(writer.put).not.toHaveBeenCalled();
  });
  it("blocks duplicate ids before writing", async () => {
    expect(
      (await setup().call([item(1), item(1, "611B_alt.png")])).status,
    ).toBe(400);
  });
  it.each([[], [item(1), item(2), item(3)], null])(
    "bounds batch size",
    async (value) => {
      expect((await setup().call(value)).status).toBe(400);
    },
  );
  it("limits raw request size", async () => {
    expect(
      (
        await setup().call([
          { ...item(), pngBase64: "A".repeat(MAX_BATCH_BODY) },
        ])
      ).status,
    ).toBe(413);
  });
  it("continues after one layer fails", async () => {
    const { call, writer } = setup();
    const result = await call([
      { ...item(), pngBase64: "invalid" },
      item(2, "611B_alt.png"),
    ]);
    expect(
      result.body.results.map((r: { status: string }) => r.status),
    ).toEqual(["failed", "success"]);
    expect(writer.put).toHaveBeenCalledTimes(1);
  });
  it("validates confirmed character against filename", async () => {
    const { call, writer } = setup();
    expect(
      (await call([{ ...item(), character: "你" }])).body.results[0].code,
    ).toBe("INVALID_FILENAME");
    expect(writer.put).not.toHaveBeenCalled();
  });
  it("rejects missing overwrite ETag", async () => {
    const { call, writer } = setup();
    expect(
      (await call([{ ...item(), overwrite: true }])).body.results[0].code,
    ).toBe("OVERWRITE_REQUIRED");
    expect(writer.put).not.toHaveBeenCalled();
  });
  it("passes confirmed overwrite ETag to conditional storage", async () => {
    const { call, writer } = setup();
    await call([{ ...item(), overwrite: true, expectedEtag: '"abc"' }]);
    expect(writer.put).toHaveBeenCalledWith("611B.png", png, '"abc"');
  });
  it("safely retries identical content after a lost response", async () => {
    const { call, writer } = setup();
    writer.put.mockRejectedValueOnce(
      new CloudStorageError("GLYPH_CONFLICT", "conflict", 409),
    );
    expect((await call([item()])).body.results[0].status).toBe("success");
    expect(writer.reindex).toHaveBeenCalled();
  });
  it("never overwrites different bytes on conflict", async () => {
    const { call, writer } = setup();
    writer.put.mockRejectedValueOnce(
      new CloudStorageError("GLYPH_CONFLICT", "conflict", 409),
    );
    writer.download.mockResolvedValueOnce({
      bytes: Buffer.from("different"),
      contentType: "image/png",
    });
    expect((await call([item()])).body.results[0].code).toBe("GLYPH_CONFLICT");
    expect(writer.reindex).not.toHaveBeenCalled();
  });
  it("reports saved-but-index-pending separately from failed PNGs", async () => {
    const { call, writer } = setup();
    writer.put.mockRejectedValueOnce(
      new CloudStorageError("GLYPH_CHANGED_INDEX_PENDING", "sync", 503),
    );
    expect((await call([item()])).body.results[0]).toMatchObject({
      status: "success",
      code: "GLYPH_CHANGED_INDEX_PENDING",
    });
  });
  it("sanitizes SDK failures and continues the batch", async () => {
    const { call, writer } = setup();
    writer.put.mockRejectedValueOnce(new Error("private secret"));
    const result = await call([item(), item(2, "611B_alt.png")]);
    expect(JSON.stringify(result)).not.toContain("private secret");
    expect(result.body.results[1].status).toBe("success");
  });
});

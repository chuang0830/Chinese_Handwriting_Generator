import { afterEach, expect, it, vi } from "vitest";
import {
  mkdtemp,
  writeFile,
  readFile,
  rm,
  mkdir,
  access,
} from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  migrateGlyphs,
  validatePng,
  type MigrationStore,
} from "../tooling/glyphMigration";
const temporary: string[] = [];
const png = () =>
  new Uint8Array(
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==",
      "base64",
    ),
  );
async function directory() {
  const path = await mkdtemp(join(tmpdir(), "glyph-migrate-"));
  temporary.push(path);
  return path;
}
function store(initial: Record<string, Uint8Array> = {}) {
  const objects = new Map(Object.entries(initial));
  const api: MigrationStore = {
    list: vi.fn(async () => [...objects.keys()]),
    read: vi.fn(async (key) => objects.get(key)!),
    write: vi.fn(async (key, bytes) => {
      if (objects.has(key)) throw new Error("collision");
      objects.set(key, bytes);
    }),
    readPublic: vi.fn(async (key) => ({
      bytes: objects.get(key)!,
      allowOrigin: "*",
      contentType: "image/png",
    })),
  };
  return { api, objects };
}
afterEach(async () => {
  await Promise.all(
    temporary
      .splice(0)
      .map((path) => rm(path, { recursive: true, force: true })),
  );
});
it("dry-runs missing files without writes or cleanup", async () => {
  const path = await directory();
  await writeFile(join(path, "6211.png"), png());
  const { api } = store();
  const report = await migrateGlyphs(path, api);
  expect(report.items[0]!.status).toBe("missing");
  expect(api.write).not.toHaveBeenCalled();
  expect(report.complete).toBe(false);
  await access(path);
});
it("compares every existing file and stops before any writes on a conflict", async () => {
  const path = await directory();
  await writeFile(join(path, "611B.png"), png());
  await writeFile(join(path, "6211.png"), png());
  const bytes = png();
  bytes[bytes.length - 1] = bytes[bytes.length - 1]! ^ 1;
  const { api } = store({ "6211.png": bytes });
  const report = await migrateGlyphs(path, api, {
    apply: true,
    removeLocal: true,
  });
  expect(report.items.find((i) => i.filename === "6211.png")!.status).toBe(
    "conflict",
  );
  expect(api.write).not.toHaveBeenCalled();
  expect(report.localRemoved).toBe(false);
  await access(path);
});
it("uploads bytes unchanged, verifies public PNG and CORS, retains unrelated cloud glyphs", async () => {
  const path = await directory();
  await writeFile(join(path, "6211.png"), png());
  await writeFile(join(path, "611B_alt2.png"), png());
  const { api, objects } = store({
    "glyphs/6211.png": png(),
    "4F60.png": png(),
  });
  const report = await migrateGlyphs(path, api, { apply: true });
  expect(report.complete).toBe(true);
  expect(report.localCount).toBe(2);
  expect(report.remoteCount).toBe(3);
  expect(api.write).toHaveBeenCalledTimes(1);
  expect(new Uint8Array(objects.get("611B_alt2.png")!)).toEqual(png());
  expect(report.items.find((i) => i.filename === "6211.png")!.key).toBe(
    "glyphs/6211.png",
  );
  await access(path);
});
it("removes local assets only after every byte and public image has verified", async () => {
  const path = await directory();
  await writeFile(join(path, "6211.png"), png());
  const { api } = store();
  const report = await migrateGlyphs(path, api, {
    apply: true,
    removeLocal: true,
  });
  expect(report.localRemoved).toBe(true);
  await expect(access(path)).rejects.toThrow();
});
it.each(["cors", "bytes", "content-type"])(
  "keeps local files after %s verification failure",
  async (mode) => {
    const path = await directory();
    await writeFile(join(path, "6211.png"), png());
    const { api } = store();
    api.readPublic = async () => ({
      bytes: mode === "bytes" ? new Uint8Array([1]) : png(),
      allowOrigin: mode === "cors" ? "https://other.example" : "*",
      contentType: mode === "content-type" ? "text/html" : "image/png",
    });
    await expect(
      migrateGlyphs(path, api, { apply: true, removeLocal: true }),
    ).rejects.toThrow("未刪除");
    expect(await readFile(join(path, "6211.png"))).toEqual(Buffer.from(png()));
  },
);
it("stops cleanup if files change during verification", async () => {
  const path = await directory();
  await writeFile(join(path, "6211.png"), png());
  const { api } = store();
  api.readPublic = async () => {
    await writeFile(join(path, "6211.png"), "changed");
    return { bytes: png(), allowOrigin: "*", contentType: "image/png" };
  };
  await expect(
    migrateGlyphs(path, api, { apply: true, removeLocal: true }),
  ).rejects.toThrow("清理前");
  await access(path);
});
it("rejects unknown directories even when named README.md", async () => {
  const path = await directory();
  await mkdir(join(path, "README.md"));
  await expect(
    migrateGlyphs(path, store().api, { apply: true, removeLocal: true }),
  ).rejects.toThrow("子目錄");
});
it("does not delete if listing or credentials fail", async () => {
  const path = await directory();
  await writeFile(join(path, "6211.png"), png());
  const { api } = store();
  api.list = async () => {
    throw new Error("network");
  };
  await expect(
    migrateGlyphs(path, api, { apply: true, removeLocal: true }),
  ).rejects.toThrow("network");
  await access(path);
});
it("rejects invalid and empty PNG bytes", () => {
  expect(() => validatePng(new Uint8Array())).toThrow();
  const bytes = png();
  bytes[16] = bytes[17] = bytes[18] = bytes[19] = 0;
  expect(() => validatePng(bytes)).toThrow();
});

it("retains the explicitly selected R2 version and never overwrites or creates an alt", async () => {
  const path = await directory();
  await writeFile(join(path, "60F3.png"), png());
  const remoteBytes = png();
  remoteBytes[remoteBytes.length - 1] =
    remoteBytes[remoteBytes.length - 1]! ^ 1;
  const { api, objects } = store({ "60F3.png": remoteBytes });
  const report = await migrateGlyphs(path, api, {
    apply: true,
    keepRemote: ["60F3.png"],
  });
  expect(report.complete).toBe(true);
  expect(report.items[0]!.status).toBe("retained-r2");
  expect(report.items[0]!.expectedRemoteSha256).not.toBe(
    report.items[0]!.sha256,
  );
  expect(api.write).not.toHaveBeenCalled();
  expect([...objects.keys()]).toEqual(["60F3.png"]);
  expect(new Uint8Array(await readFile(join(path, "60F3.png")))).toEqual(png());
});
it("does not suppress unrelated filename conflicts", async () => {
  const path = await directory();
  await writeFile(join(path, "60F3.png"), png());
  await writeFile(join(path, "6211.png"), png());
  const different = png();
  different[different.length - 1] = different[different.length - 1]! ^ 1;
  const { api } = store({ "60F3.png": different, "6211.png": different });
  const report = await migrateGlyphs(path, api, {
    apply: true,
    keepRemote: ["60F3.png"],
  });
  expect(report.items.find((i) => i.filename === "6211.png")!.status).toBe(
    "conflict",
  );
  expect(api.write).not.toHaveBeenCalled();
  expect(report.complete).toBe(false);
});
it("refuses a local replacement when the selected R2 object is missing", async () => {
  const path = await directory();
  await writeFile(join(path, "60F3.png"), png());
  const { api } = store();
  await expect(
    migrateGlyphs(path, api, { apply: true, keepRemote: ["60F3.png"] }),
  ).rejects.toThrow("R2 版本不存在");
  expect(api.write).not.toHaveBeenCalled();
});
it("can clean up the rejected local version only after verifying the selected R2 bytes", async () => {
  const path = await directory();
  await writeFile(join(path, "60F3.png"), png());
  const different = png();
  different[different.length - 1] = different[different.length - 1]! ^ 1;
  const { api } = store({ "60F3.png": different });
  const report = await migrateGlyphs(path, api, {
    apply: true,
    removeLocal: true,
    keepRemote: ["60F3.png"],
  });
  expect(report.localRemoved).toBe(true);
  expect(api.write).not.toHaveBeenCalled();
});

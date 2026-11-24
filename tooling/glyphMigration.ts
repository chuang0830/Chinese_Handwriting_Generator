import { createHash } from "node:crypto";
import { readdir, readFile, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { parseCloudGlyphKey } from "../shared/glyphFilename";
export interface MigrationStore {
  list(): Promise<readonly string[]>;
  read(key: string): Promise<Uint8Array>;
  write(key: string, bytes: Uint8Array): Promise<void>;
  readPublic(
    key: string,
    origin: string,
  ): Promise<{
    bytes: Uint8Array;
    allowOrigin: string | null;
    contentType: string | null;
  }>;
}
export interface MigrationItem {
  filename: string;
  key: string;
  bytes: number;
  sha256: string;
  expectedRemoteSha256: string;
  status: "missing" | "identical" | "conflict" | "uploaded" | "retained-r2";
  verified: boolean;
  publicVerified: boolean;
}
export interface MigrationReport {
  version: 1;
  createdAt: string;
  localCount: number;
  remoteCount: number;
  items: MigrationItem[];
  complete: boolean;
  localRemoved: boolean;
}
export class GlyphMigrationError extends Error {}
export const digest = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
export function validatePng(bytes: Uint8Array): void {
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  if (
    bytes.length < 33 ||
    !signature.every((value, i) => bytes[i] === value) ||
    String.fromCharCode(...bytes.subarray(12, 16)) !== "IHDR"
  )
    throw new GlyphMigrationError("素材不是有效的 PNG，未上傳。");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (
    !view.getUint32(16) ||
    !view.getUint32(20) ||
    bytes.length > 16 * 1024 * 1024
  )
    throw new GlyphMigrationError("PNG 尺寸或大小不符合遷移限制。");
}
export async function migrateGlyphs(
  directory: string,
  store: MigrationStore,
  options: {
    apply?: boolean;
    removeLocal?: boolean;
    origin?: string;
    keepRemote?: readonly string[];
  } = {},
): Promise<MigrationReport> {
  const keepRemote = new Set(options.keepRemote ?? []);
  for (const filename of keepRemote)
    if (filename.includes("/") || !parseCloudGlyphKey(filename))
      throw new GlyphMigrationError("保留 R2 的決策必須使用合法 PNG 檔名。");
  const children = await readdir(directory, { withFileTypes: true });
  // Reject unrecognized files rather than silently deleting unverified artwork.
  const unknown = children.filter(
    (item) =>
      !item.isFile() ||
      (!["README.md", ".DS_Store"].includes(item.name) &&
        !parseCloudGlyphKey(item.name)),
  );
  if (unknown.length)
    throw new GlyphMigrationError(
      "本地字庫有不符合 Unicode PNG 命名的檔案或子目錄；請先整理，未修改任何資料。",
    );
  const files = children
    .filter((item) => parseCloudGlyphKey(item.name))
    .map((item) => item.name)
    .sort();
  if (!files.length)
    throw new GlyphMigrationError("本地字庫沒有可遷移的 PNG。");
  const remote = new Set(await store.list());
  const report: MigrationReport = {
    version: 1,
    createdAt: new Date().toISOString(),
    localCount: files.length,
    remoteCount: remote.size,
    items: [],
    complete: false,
    localRemoved: false,
  };
  // Compare every existing remote object before doing any writes.
  for (const filename of files) {
    const bytes = await readFile(resolve(directory, filename));
    validatePng(bytes);
    const key = remote.has(filename)
      ? filename
      : remote.has(`glyphs/${filename}`)
        ? `glyphs/${filename}`
        : filename;
    const sha256 = digest(bytes);
    let status: MigrationItem["status"] = "missing";
    let expectedRemoteSha256 = sha256;
    if (keepRemote.has(filename) && !remote.has(key))
      throw new GlyphMigrationError(
        "已指定保留的 R2 版本不存在，未使用本地版本替代。",
      );
    if (remote.has(key)) {
      const remoteBytes = await store.read(key);
      const remoteHash = digest(remoteBytes);
      status = remoteHash === sha256 ? "identical" : "conflict";
      if (status === "conflict" && keepRemote.has(filename)) {
        validatePng(remoteBytes);
        status = "retained-r2";
        expectedRemoteSha256 = remoteHash;
      }
    }
    report.items.push({
      filename,
      key,
      bytes: bytes.length,
      sha256,
      expectedRemoteSha256,
      status,
      verified: false,
      publicVerified: false,
    });
  }
  if (report.items.some((item) => item.status === "conflict") || !options.apply)
    return report;
  for (const item of report.items) {
    const bytes = await readFile(resolve(directory, item.filename));
    if (digest(bytes) !== item.sha256)
      throw new GlyphMigrationError(
        "素材在遷移期間有變更，已停止；本地資料保留。",
      );
    if (item.status === "missing") {
      // Recheck so an object created after preflight is not accidentally overwritten.
      if ((await store.list()).includes(item.key))
        throw new GlyphMigrationError(
          "R2 同名檔案在遷移期間新增，已停止避免覆蓋。",
        );
      await store.write(item.key, bytes);
      item.status = "uploaded";
    }
    item.verified =
      digest(await store.read(item.key)) === item.expectedRemoteSha256;
    const image = await store.readPublic(
      item.key,
      options.origin ?? "http://localhost:3000",
    );
    item.publicVerified =
      digest(image.bytes) === item.expectedRemoteSha256 &&
      (image.allowOrigin === "*" ||
        image.allowOrigin === (options.origin ?? "http://localhost:3000")) &&
      !!image.contentType?.toLowerCase().startsWith("image/png");
    if (!item.verified || !item.publicVerified)
      throw new GlyphMigrationError(
        "R2 內容、公開 PNG 或 CORS 驗證失敗；未刪除本地字庫。",
      );
  }
  const after = new Set(await store.list());
  report.remoteCount = after.size;
  report.complete = report.items.every(
    (item) => after.has(item.key) && item.verified && item.publicVerified,
  );
  if (options.removeLocal && report.complete) {
    // Re-read both local files and remote bytes immediately before cleanup.
    const current = await readdir(directory, { withFileTypes: true });
    if (
      current.some(
        (item) =>
          !item.isFile() ||
          (!files.includes(item.name) &&
            !["README.md", ".DS_Store"].includes(item.name)),
      )
    )
      throw new GlyphMigrationError("驗證後目錄有新檔案，未刪除本地字庫。");
    for (const item of report.items)
      if (
        digest(await readFile(resolve(directory, item.filename))) !==
          item.sha256 ||
        digest(await store.read(item.key)) !== item.expectedRemoteSha256
      )
        throw new GlyphMigrationError("清理前雜湊不一致，未刪除本地字庫。");
    await rm(directory, { recursive: true });
    report.localRemoved = true;
  }
  return report;
}

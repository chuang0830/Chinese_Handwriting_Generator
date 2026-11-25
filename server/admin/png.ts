import { PNG } from "pngjs";
import { inflateSync } from "node:zlib";
import { CloudStorageError } from "../errors.js";
export const MAX_PNG_BYTES = 2 * 1024 * 1024;
export function decodeUpload(base64: unknown): Buffer {
  if (
    typeof base64 !== "string" ||
    !base64 ||
    base64.length > Math.ceil(MAX_PNG_BYTES / 3) * 4 ||
    base64.length % 4 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)
  )
    throw new CloudStorageError(
      "INVALID_PNG",
      "請選擇 2 MB 以下的有效 PNG。",
      400,
    );
  const bytes = Buffer.from(base64, "base64");
  if (
    bytes.length > MAX_PNG_BYTES ||
    bytes.toString("base64") !== base64 ||
    bytes.length < 33 ||
    !bytes
      .subarray(0, 8)
      .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
    bytes.toString("ascii", 12, 16) !== "IHDR"
  )
    throw new CloudStorageError("INVALID_PNG", "檔案不是有效 PNG。", 400);
  const width = bytes.readUInt32BE(16),
    height = bytes.readUInt32BE(20);
  if (
    !width ||
    !height ||
    width > 4096 ||
    height > 4096 ||
    width * height > 4_000_000
  )
    throw new CloudStorageError(
      "INVALID_PNG_SIZE",
      "PNG 單邊最多 4096 px，總像素最多 400 萬。",
      400,
    );
  try {
    // pngjs bounds ordinary scanlines, but its interlaced path uses unbounded inflate.
    // Preflight Adam7 compressed data with an explicit output cap before decoding.
    if (bytes[28] === 1) {
      const idat: Buffer[] = [];
      for (let offset = 8; offset + 12 <= bytes.length;) {
        const length = bytes.readUInt32BE(offset);
        if (offset + length + 12 > bytes.length) throw new Error();
        if (bytes.toString("ascii", offset + 4, offset + 8) === "IDAT")
          idat.push(bytes.subarray(offset + 8, offset + 8 + length));
        offset += length + 12;
      }
      inflateSync(Buffer.concat(idat), { maxOutputLength: 32_000_000 + 65536 });
    }
    const decoded = PNG.sync.read(bytes, { checkCRC: true });
    let nonblank = false;
    for (let i = 3; i < decoded.data.length; i += 4)
      if (decoded.data[i]) {
        nonblank = true;
        break;
      }
    if (!nonblank) throw new Error();
  } catch {
    throw new CloudStorageError(
      "INVALID_PNG",
      "PNG 已損毀或完全透明，請重新匯出。",
      400,
    );
  }
  return bytes;
}

import { CloudStorageError } from "../errors.js";
export const MAX_DOWNLOAD_BYTES = 2 * 1024 * 1024;
export async function readBoundedDownload(
  body: AsyncIterable<Uint8Array>,
): Promise<Uint8Array> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of body) {
    size += chunk.byteLength;
    if (size > MAX_DOWNLOAD_BYTES)
      throw new CloudStorageError(
        "INVALID_DOWNLOAD",
        "字圖超過 2 MB 下載限制。",
        413,
      );
    chunks.push(Buffer.from(chunk));
  }
  if (!size)
    throw new CloudStorageError("INVALID_DOWNLOAD", "字圖內容為空。", 400);
  return Buffer.concat(chunks);
}

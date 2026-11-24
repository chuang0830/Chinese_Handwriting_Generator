export function downloadFilename(id: string) {
  return `chinese-handwriting-${id.replace(/[^a-z0-9-]/gi, "-")}.png`;
}
export async function downloadCanvas(canvas: HTMLCanvasElement, id: string) {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) =>
        b
          ? resolve(b)
          : reject(new Error("PNG export failed. Please try again.")),
      "image/png",
    );
  });
  downloadBlob(blob, downloadFilename(id));
}
export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

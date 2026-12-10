export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
export function validateImage(file: Blob) {
  if (!file.size) throw new Error("Ảnh trống hoặc không hợp lệ.");
  if (file.size > MAX_IMAGE_BYTES)
    throw new Error("Ảnh quá lớn. Vui lòng chọn ảnh dưới 20 MB.");
  if (file.type && !file.type.startsWith("image/"))
    throw new Error("Vui lòng chọn file hình ảnh.");
  if (/svg|xml/i.test(file.type))
    throw new Error(
      "Vui lòng chọn ảnh JPEG, PNG, WebP hoặc ảnh chụp có thể giải mã.",
    );
}
export function fitDimensions(width: number, height: number, max = 1200) {
  if (width <= 0 || height <= 0 || max <= 0)
    throw new Error("Kích thước ảnh không hợp lệ.");
  const ratio = Math.min(1, max / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * ratio)),
    height: Math.max(1, Math.round(height * ratio)),
  };
}
export function dominantColor(data: Uint8ClampedArray): string {
  const bins = new Map<
    string,
    { count: number; r: number; g: number; b: number }
  >();
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! < 128) continue;
    const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
    // Exclude bright photo backgrounds where possible.
    if (Math.min(r, g, b) > 220 && Math.max(r, g, b) - Math.min(r, g, b) < 18)
      continue;
    const key = `${r >> 5},${g >> 5},${b >> 5}`;
    const bin = bins.get(key) ?? { count: 0, r: 0, g: 0, b: 0 };
    bin.count++;
    bin.r += r;
    bin.g += g;
    bin.b += b;
    bins.set(key, bin);
  }
  const best = [...bins.values()].sort((a, b) => b.count - a.count)[0];
  return best
    ? "#" +
        [best.r, best.g, best.b]
          .map((v) =>
            Math.round(v / best.count)
              .toString(16)
              .padStart(2, "0"),
          )
          .join("")
    : "#f5f5f0";
}
export async function processImage(
  file: Blob,
  max = 1200,
): Promise<{ image: Blob; color: string }> {
  validateImage(file);
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    try {
      await img.decode();
    } catch {
      throw new Error(
        "Trình duyệt không đọc được ảnh này. Hãy chuyển sang JPEG, PNG hoặc WebP.",
      );
    }
    if (img.naturalWidth * img.naturalHeight > 80_000_000)
      throw new Error("Ảnh vượt 80 megapixel. Hãy chọn ảnh nhỏ hơn.");
    const canvas = document.createElement("canvas");
    const dimensions = fitDimensions(img.naturalWidth, img.naturalHeight, max);
    canvas.width = dimensions.width;
    canvas.height = dimensions.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Trình duyệt không hỗ trợ xử lý ảnh.");
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const sample = document.createElement("canvas");
    sample.width = 64;
    sample.height = 64;
    const sampleCtx = sample.getContext("2d")!;
    sampleCtx.drawImage(canvas, 0, 0, 64, 64);
    const color = dominantColor(sampleCtx.getImageData(0, 0, 64, 64).data);
    const image = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) =>
          blob ? resolve(blob) : reject(new Error("Không thể nén ảnh.")),
        "image/webp",
        0.82,
      ),
    );
    return { image, color };
  } finally {
    URL.revokeObjectURL(url);
  }
}

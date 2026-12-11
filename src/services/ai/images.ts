import type { AiImage, ImageCrop } from "./types";
export async function imageHash(blob: Blob) {
  return Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()),
    ),
  )
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("");
}
export async function thumbnail(
  blob: Blob,
  id: string,
  max = 320,
  crop?: ImageCrop,
): Promise<AiImage> {
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const region = crop ?? { x: 0, y: 0, width: 100, height: 100 };
    if (
      ![region.x, region.y, region.width, region.height].every(
        Number.isFinite,
      ) ||
      region.x < 0 ||
      region.y < 0 ||
      region.width <= 0 ||
      region.height <= 0 ||
      region.x + region.width > 100 ||
      region.y + region.height > 100
    )
      throw new Error("Vùng cắt ảnh AI không hợp lệ.");
    const sx = (image.naturalWidth * region.x) / 100,
      sy = (image.naturalHeight * region.y) / 100,
      sw = (image.naturalWidth * region.width) / 100,
      sh = (image.naturalHeight * region.height) / 100;
    const canvas = document.createElement("canvas"),
      ratio = Math.min(1, max / Math.max(sw, sh));
    canvas.width = Math.max(1, Math.round(sw * ratio));
    canvas.height = Math.max(1, Math.round(sh * ratio));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Không thể tạo ảnh nhỏ để gửi AI.");
    context.fillStyle = "#f8f6f2";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    // Transient request data only. Never persisted as base64 in localStorage/IndexedDB.
    return {
      id,
      mimeType: "image/jpeg",
      data: canvas.toDataURL("image/jpeg", 0.72).split(",")[1]!,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

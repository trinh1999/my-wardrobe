import JSZip from "jszip";
import { item } from "./fixtures";

// Synthetic ZIPs: no production or personal images are copied into the repository.
export async function makeBackupZip(
  count: number,
  bytes: Uint8Array,
  type = "image/jpeg",
  prefix = "restore",
) {
  const zip = new JSZip();
  const clothes = Array.from({ length: count }, (_, index) => {
    const id = `${prefix}-${String(index + 1).padStart(3, "0")}`;
    const path = `images/${id}.original`;
    zip.file(path, bytes);
    return {
      ...item(id, "Áo", { name: `Món đồ backup ${index + 1}` }),
      image: { path, type },
    };
  });
  zip.file(
    "manifest.json",
    JSON.stringify({
      format: "my-wardrobe",
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      clothes,
      outfits: [],
      wearHistory: [],
      settings: [],
    }),
  );
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

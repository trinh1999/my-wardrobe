import JSZip from "jszip";
import {
  analysisMetadataSchema,
  cropSchema,
  profileSchema,
  aiOutfitSchema,
  feedbackSchema,
  isBackupSetting,
} from "./ai/backupData";
import type { OutfitFeedback } from "./ai/types";
import {
  categories,
  type Clothing,
  type Outfit,
  type Setting,
  type WearEntry,
} from "../types";
import { db, SCHEMA_VERSION, type WardrobeDatabase } from "./database";
import { toPlainData } from "./cloneable";

const MAX_ZIP = 100 * 1024 * 1024,
  MAX_TOTAL = 250 * 1024 * 1024,
  MAX_META = 5 * 1024 * 1024;
interface ImageReference {
  path: string;
  type: string;
}
type ClothingRecord = Omit<Clothing, "image" | "processedImage"> & {
  image: ImageReference;
  processedImage?: ImageReference;
};
interface Manifest {
  format: "my-wardrobe";
  schemaVersion: number;
  exportedAt: string;
  clothes: ClothingRecord[];
  outfits: Outfit[];
  wearHistory: WearEntry[];
  settings: Setting[];
  feedback?: OutfitFeedback[];
}
export interface BackupData {
  clothes: Clothing[];
  outfits: Outfit[];
  wearHistory: WearEntry[];
  settings: Setting[];
  feedback?: OutfitFeedback[];
}
function assert(
  condition: unknown,
  message = "File backup không hợp lệ.",
): asserts condition {
  if (!condition) throw new Error(message);
}
function object(value: unknown): asserts value is Record<string, unknown> {
  assert(value && typeof value === "object" && !Array.isArray(value));
}
function string(value: unknown, max = 10000): asserts value is string {
  assert(typeof value === "string" && value.length <= max);
}
function identifier(value: unknown): asserts value is string {
  string(value, 100);
  assert(/^[a-zA-Z0-9_-]+$/.test(value));
}
function strings(value: unknown, max = 100): asserts value is string[] {
  assert(Array.isArray(value) && value.length <= max);
  value.forEach((x) => string(x, 1000));
}
function count(value: unknown) {
  assert(Number.isSafeInteger(value) && Number(value) >= 0);
}
function date(value: unknown) {
  string(value, 40);
  assert(Number.isFinite(Date.parse(value)));
}
function validateClothing(raw: unknown): asserts raw is ClothingRecord {
  object(raw);
  identifier(raw.id);
  string(raw.name, 120);
  assert(raw.name.trim());
  assert(categories.includes(raw.category as Clothing["category"]));
  for (const key of ["subcategory", "pattern", "material", "notes"])
    string(raw[key]);
  assert(/^#[\da-f]{6}$/i.test(String(raw.color)));
  assert(
    raw.secondaryColor === "" ||
      /^#[\da-f]{6}$/i.test(String(raw.secondaryColor)),
  );
  for (const key of ["styles", "seasons", "occasions"]) strings(raw[key]);
  assert(typeof raw.favorite === "boolean");
  count(raw.wearCount);
  assert(
    Number.isInteger(raw.formality) &&
      Number(raw.formality) >= 1 &&
      Number(raw.formality) <= 3,
  );
  date(raw.createdAt);
  date(raw.updatedAt);
  if (raw.profile !== undefined) {
    const result = profileSchema.safeParse(raw.profile);
    assert(
      result.success && result.data.id === raw.id,
      "Hồ sơ trang phục trong backup không hợp lệ.",
    );
    raw.profile = result.data;
  }
  if (raw.aiCrop !== undefined) {
    const crop = cropSchema.safeParse(raw.aiCrop);
    assert(crop.success, "Vùng cắt ảnh AI trong backup không hợp lệ.");
    raw.aiCrop = crop.data;
  }
  if (raw.ai !== undefined) {
    const result = analysisMetadataSchema.safeParse(raw.ai);
    assert(result.success, "Thông tin phân tích AI trong backup không hợp lệ.");
    raw.ai = result.data;
  }
}
function validateOutfit(raw: unknown): asserts raw is Outfit {
  object(raw);
  identifier(raw.id);
  string(raw.name, 120);
  strings(raw.clothingIds);
  assert(
    raw.clothingIds.length &&
      new Set(raw.clothingIds).size === raw.clothingIds.length,
  );
  strings(raw.reasons);
  strings(raw.missing);
  string(raw.tips);
  string(raw.notes);
  count(raw.wearCount);
  assert(
    Number.isFinite(raw.score) &&
      Number(raw.score) >= 0 &&
      Number(raw.score) <= 100,
  );
  date(raw.createdAt);
  date(raw.updatedAt);
  if (raw.ai !== undefined) {
    const result = aiOutfitSchema.safeParse(raw.ai);
    assert(result.success, "Thông tin outfit AI trong backup không hợp lệ.");
    assert(
      new Set(result.data.itemIds).size === result.data.itemIds.length &&
        result.data.itemIds.length === (raw.clothingIds as string[]).length &&
        result.data.itemIds.every((id) =>
          (raw.clothingIds as string[]).includes(id),
        ),
      "ID outfit AI không khớp.",
    );
    assert(
      !result.data?.anchorItemId ||
        result.data.itemIds.includes(result.data.anchorItemId),
      "ID món chủ đạo AI không khớp.",
    );
    const refinement = result.data.refinement;
    if (refinement) {
      const same = (a: string[], b: string[]) =>
        a.length === b.length &&
        [...a].sort().join("|") === [...b].sort().join("|");
      assert(
        same(refinement.refinedItemIds, result.data.itemIds) &&
          same(
            refinement.keptItemIds,
            refinement.originalItemIds.filter((id) =>
              refinement.refinedItemIds.includes(id),
            ),
          ) &&
          same(
            refinement.addedItemIds,
            refinement.refinedItemIds.filter(
              (id) => !refinement.originalItemIds.includes(id),
            ),
          ) &&
          same(
            refinement.removedItemIds,
            refinement.originalItemIds.filter(
              (id) => !refinement.refinedItemIds.includes(id),
            ),
          ) &&
          refinement.verifiedImageIds.every((id) =>
            refinement.originalItemIds.includes(id),
          ) &&
          [
            refinement.originalItemIds,
            refinement.refinedItemIds,
            refinement.verifiedImageIds,
          ].every((ids) => new Set(ids).size === ids.length) &&
          (result.data.refinementOptions?.keepAnchor === false ||
            !result.data.requestContext?.anchorId ||
            result.data.itemIds.includes(result.data.requestContext.anchorId)),
        "Thông tin nâng cao không khớp phiên bản outfit trong backup.",
      );
      assert(
        (refinement.stylingActions ?? []).every((a) =>
          a.itemIds.every((id) => refinement.refinedItemIds.includes(id)),
        ),
        "Hướng dẫn styling tham chiếu món không thuộc outfit trong backup.",
      );
    }
    raw.ai = result.data;
  }
}
function uniqueIds(records: { id: string }[]) {
  assert(
    new Set(records.map((r) => r.id)).size === records.length,
    "Backup có ID trùng lặp.",
  );
}
export async function exportBackup(database = db): Promise<Blob> {
  const data = await database.transaction("r", database.tables, async () => ({
    clothes: await database.clothes.toArray(),
    outfits: await database.outfits.toArray(),
    wearHistory: await database.wearHistory.toArray(),
    settings: (await database.settings.toArray()).filter((s) =>
      isBackupSetting(s.key),
    ),
    feedback: await database.feedback.toArray(),
  }));
  const zip = new JSZip();
  const clothes: ClothingRecord[] = [];
  for (const item of data.clothes) {
    const { image, processedImage, ...record } = item;
    const path = `images/${item.id}.original`;
    zip.file(path, await image.arrayBuffer());
    const saved: ClothingRecord = {
      ...record,
      image: { path, type: image.type },
    };
    if (processedImage) {
      const processedPath = `images/${item.id}.processed`;
      zip.file(processedPath, await processedImage.arrayBuffer());
      saved.processedImage = { path: processedPath, type: processedImage.type };
    }
    clothes.push(saved);
  }
  const manifest: Manifest = {
    ...data,
    clothes,
    format: "my-wardrobe",
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
  };
  const metadata = JSON.stringify(manifest);
  assert(
    new TextEncoder().encode(metadata).length <= MAX_META,
    "Metadata vượt giới hạn backup 5 MB.",
  );
  const total = data.clothes.reduce(
    (sum, c) => sum + c.image.size + (c.processedImage?.size ?? 0),
    0,
  );
  assert(
    total <= MAX_TOTAL && clothes.length * 2 + 1 <= 5000,
    "Tủ đồ vượt giới hạn backup 250 MB hoặc 5000 file.",
  );
  zip.file("manifest.json", metadata);
  const blob = await zip.generateAsync({
    type: "blob",
    compression: "DEFLATE",
    compressionOptions: { level: 3 },
  });
  assert(
    blob.size <= MAX_ZIP,
    "Backup vượt 100 MB. Hãy giảm dung lượng ảnh trước khi xuất.",
  );
  return blob;
}
function rasterType(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    return "image/jpeg";
  if (
    bytes[0] === 0x89 &&
    new TextDecoder().decode(bytes.slice(1, 4)) === "PNG"
  )
    return "image/png";
  if (
    new TextDecoder().decode(bytes.slice(0, 4)) === "RIFF" &&
    new TextDecoder().decode(bytes.slice(8, 12)) === "WEBP"
  )
    return "image/webp";
  throw new Error(
    "Backup chứa ảnh không hợp lệ; chỉ chấp nhận JPEG, PNG, WebP đã nén.",
  );
}
export async function readBackup(file: Blob): Promise<BackupData> {
  assert(
    file.size > 0 && file.size <= MAX_ZIP,
    "Chọn file ZIP backup dưới 100 MB.",
  );
  const zip = await JSZip.loadAsync(await file.arrayBuffer(), {
    checkCRC32: false,
  });
  const entries = Object.values(zip.files);
  assert(entries.length <= 5000, "Backup có quá nhiều file.");
  // Inspect declared uncompressed lengths before allocating/decompressing content.
  let declaredTotal = 0;
  for (const entry of entries) {
    const size =
      (entry as unknown as { _data?: { uncompressedSize?: number } })._data
        ?.uncompressedSize ?? 0;
    assert(
      Number.isSafeInteger(size) && size >= 0 && size <= 20 * 1024 * 1024,
      "File trong backup quá lớn.",
    );
    declaredTotal += size;
  }
  assert(declaredTotal <= MAX_TOTAL, "Backup sau giải nén vượt 250 MB.");
  const meta = zip.file("manifest.json");
  assert(meta, "Thiếu manifest.json trong backup.");
  const metaBytes = await meta.async("uint8array");
  assert(metaBytes.length <= MAX_META, "Metadata backup quá lớn.");
  const raw: unknown = JSON.parse(new TextDecoder().decode(metaBytes));
  object(raw);
  assert(raw.format === "my-wardrobe");
  assert(
    raw.schemaVersion === 1 ||
      raw.schemaVersion === 2 ||
      raw.schemaVersion === SCHEMA_VERSION,
    "Phiên bản backup chưa được hỗ trợ. Hãy cập nhật ứng dụng trước.",
  );
  for (const key of ["clothes", "outfits", "wearHistory", "settings"])
    assert(Array.isArray(raw[key]) && raw[key].length <= 10000);
  const feedbackResult = feedbackSchema
    .array()
    .max(10000)
    .safeParse(raw.feedback ?? []);
  assert(feedbackResult.success, "Feedback trong backup không hợp lệ.");
  raw.feedback = feedbackResult.data;
  const manifest = raw as unknown as Manifest;
  uniqueIds(manifest.feedback ?? []);
  manifest.clothes.forEach(validateClothing);
  manifest.outfits.forEach(validateOutfit);
  uniqueIds(manifest.clothes);
  uniqueIds(manifest.outfits);
  const ids = new Set(manifest.clothes.map((c) => c.id));
  assert(
    manifest.outfits.every((o) => o.clothingIds.every((id) => ids.has(id))),
    "Outfit tham chiếu món đồ không tồn tại.",
  );
  for (const entry of manifest.wearHistory) {
    object(entry);
    identifier(entry.id);
    identifier(entry.outfitId);
    strings(entry.clothingIds);
    date(entry.wornAt);
    assert(
      entry.clothingIds.every((id) => ids.has(id)),
      "Lịch sử tham chiếu món đồ không tồn tại.",
    );
  }
  uniqueIds(manifest.wearHistory);
  for (const setting of manifest.settings) {
    object(setting);
    string(setting.key, 100);
    assert(["string", "boolean", "number"].includes(typeof setting.value));
    if (typeof setting.value === "string") string(setting.value);
  }
  assert(
    new Set(manifest.settings.map((s) => s.key)).size ===
      manifest.settings.length,
  );
  let total = metaBytes.length;
  const readImage = async (
    reference: ImageReference,
    id: string,
    kind: string,
  ) => {
    object(reference);
    assert(
      reference.path === `images/${id}.${kind}`,
      "Đường dẫn ảnh không hợp lệ.",
    );
    const entry = zip.file(reference.path);
    assert(entry, "Backup thiếu ảnh của món đồ.");
    const bytes = await entry.async("uint8array");
    total += bytes.length;
    assert(
      bytes.length > 0 &&
        bytes.length <= 20 * 1024 * 1024 &&
        total <= MAX_TOTAL,
      "Ảnh hoặc backup quá lớn.",
    );
    const type = rasterType(bytes);
    assert(reference.type === type, "Định dạng ảnh không khớp metadata.");
    const blob = new Blob([new Uint8Array(bytes)], { type });
    if (typeof createImageBitmap === "function") {
      const bitmap = await createImageBitmap(blob);
      try {
        assert(
          bitmap.width * bitmap.height <= 80_000_000,
          "Ảnh trong backup quá lớn.",
        );
      } finally {
        bitmap.close();
      }
    }
    return blob;
  };
  const clothes: Clothing[] = [];
  for (const record of manifest.clothes) {
    const image = await readImage(record.image, record.id, "original");
    const processedImage = record.processedImage
      ? await readImage(record.processedImage, record.id, "processed")
      : undefined;
    clothes.push({ ...record, image, processedImage });
  }
  return {
    clothes,
    outfits: manifest.outfits,
    wearHistory: manifest.wearHistory,
    settings: manifest.settings.filter((s) => isBackupSetting(s.key)),
    feedback: manifest.feedback ?? [],
  };
}
export async function restoreBackup(
  data: BackupData,
  mode: "merge" | "replace",
  database: WardrobeDatabase = db,
) {
  // The validated backup may have passed through a Vue ref or Pinia state.
  // Snapshot before starting the transaction; never pass reactive records to IDB.
  const plain = toPlainData(data);
  await database.transaction("rw", database.tables, async () => {
    if (mode === "replace")
      for (const table of database.tables) await table.clear();
    // Merge keeps existing records with matching IDs. A backup never overwrites newer local edits.
    for (const item of plain.clothes)
      if (mode === "replace" || !(await database.clothes.get(item.id)))
        await database.clothes.put(item);
    for (const item of plain.outfits)
      if (mode === "replace" || !(await database.outfits.get(item.id)))
        await database.outfits.put(item);
    for (const item of plain.wearHistory)
      if (mode === "replace" || !(await database.wearHistory.get(item.id)))
        await database.wearHistory.put(item);
    for (const item of plain.settings.filter((s) => isBackupSetting(s.key)))
      if (mode === "replace" || !(await database.settings.get(item.key)))
        await database.settings.put(item);
    for (const item of plain.feedback ?? [])
      if (mode === "replace" || !(await database.feedback.get(item.id)))
        await database.feedback.put(item);
  });
}
export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

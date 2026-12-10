import Dexie, { type Table } from "dexie";
import type { Clothing, Outfit, WearEntry, Setting } from "../types";

export const SCHEMA_VERSION = 1;
export class WardrobeDatabase extends Dexie {
  clothes!: Table<Clothing, string>;
  outfits!: Table<Outfit, string>;
  wearHistory!: Table<WearEntry, string>;
  settings!: Table<Setting, string>;
  constructor(name = "my-wardrobe") {
    super(name);
    // Never change an existing version: add .version(2).stores(...).upgrade(...) for migrations.
    this.version(SCHEMA_VERSION).stores({
      clothes: "id, category, color, createdAt, wearCount, *styles, *seasons",
      outfits: "id, createdAt, wearCount",
      wearHistory: "id, outfitId, wornAt",
      settings: "key",
    });
  }
}
export const db = new WardrobeDatabase();
export function friendlyError(error: unknown): string {
  const name =
    error && typeof error === "object" && "name" in error
      ? String(error.name)
      : "";
  if (name.includes("Quota"))
    return "Bộ nhớ thiết bị đã đầy. Hãy sao lưu rồi xóa bớt ảnh hoặc món đồ.";
  if (
    name.includes("Database") ||
    name.includes("Security") ||
    name.includes("InvalidState")
  )
    return "Không thể mở bộ nhớ cục bộ. Hãy kiểm tra quyền lưu trữ của trình duyệt và thử lại.";
  return error instanceof Error
    ? error.message
    : "Có lỗi xảy ra. Vui lòng thử lại.";
}
export async function deleteClothing(id: string, database = db) {
  await database.transaction(
    "rw",
    database.clothes,
    database.outfits,
    database.wearHistory,
    async () => {
      await database.clothes.delete(id);
      for (const outfit of await database.outfits.toArray()) {
        if (!outfit.clothingIds.includes(id)) continue;
        const clothingIds = outfit.clothingIds.filter((item) => item !== id);
        if (clothingIds.length)
          await database.outfits.update(outfit.id, {
            clothingIds,
            missing: [...outfit.missing, "Một món đồ đã bị xóa khỏi tủ"],
            updatedAt: new Date().toISOString(),
          });
        else await database.outfits.delete(outfit.id);
      }
      for (const entry of await database.wearHistory.toArray()) {
        if (entry.clothingIds.includes(id))
          await database.wearHistory.update(entry.id, {
            clothingIds: entry.clothingIds.filter((item) => item !== id),
          });
      }
    },
  );
}
export async function markWorn(outfitId: string, database = db) {
  await database.transaction(
    "rw",
    database.clothes,
    database.outfits,
    database.wearHistory,
    async () => {
      const outfit = await database.outfits.get(outfitId);
      if (!outfit) throw new Error("Không tìm thấy outfit.");
      const now = new Date().toISOString();
      await database.outfits.update(outfitId, {
        wearCount: outfit.wearCount + 1,
        updatedAt: now,
      });
      for (const id of outfit.clothingIds) {
        const item = await database.clothes.get(id);
        if (item)
          await database.clothes.update(id, {
            wearCount: item.wearCount + 1,
            updatedAt: now,
          });
      }
      await database.wearHistory.add({
        id: crypto.randomUUID(),
        outfitId,
        clothingIds: [...outfit.clothingIds],
        wornAt: now,
      });
    },
  );
}

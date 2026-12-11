import { afterEach, describe, it, expect } from "vitest";
import JSZip from "jszip";
import {
  WardrobeDatabase,
  deleteClothing,
  markWorn,
} from "../src/services/database";
import {
  exportBackup,
  readBackup,
  restoreBackup,
} from "../src/services/backup";
import { legacyOutfits as generateOutfits } from "./fixtures";
import { item, wardrobe } from "./fixtures";
const databases: WardrobeDatabase[] = [];
function database() {
  const db = new WardrobeDatabase("test-" + crypto.randomUUID());
  databases.push(db);
  return db;
}
afterEach(async () => {
  for (const db of databases.splice(0)) await db.delete();
});
describe("transactional local data", () => {
  it("persists Blob images and metadata after reopening", async () => {
    const db = database();
    await db.clothes.put(item("top", "Áo"));
    db.close();
    await db.open();
    const saved = await db.clothes.get("top");
    expect(saved!.image).toBeInstanceOf(Blob);
    expect(saved!.image.size).toBe(8);
  });
  it("records wear atomically across outfit, clothes and history", async () => {
    const db = database(),
      clothes = wardrobe();
    await db.clothes.bulkPut(clothes);
    const outfit = generateOutfits(clothes, {
      style: "Tối giản",
      occasion: "Hằng ngày",
      season: "Quanh năm",
    })[0]!;
    await db.outfits.put(outfit);
    await markWorn(outfit.id, db);
    expect((await db.outfits.get(outfit.id))!.wearCount).toBe(1);
    for (const id of outfit.clothingIds)
      expect((await db.clothes.get(id))!.wearCount).toBe(1);
    expect(await db.wearHistory.count()).toBe(1);
  });
  it("cleans outfit and history references on clothing deletion", async () => {
    const db = database(),
      top = item("top", "Áo");
    await db.clothes.put(top);
    const outfit = generateOutfits([top], {
      style: "Tối giản",
      occasion: "Hằng ngày",
      season: "Quanh năm",
    })[0]!;
    await db.outfits.put(outfit);
    await markWorn(outfit.id, db);
    await deleteClothing(top.id, db);
    expect(await db.clothes.count()).toBe(0);
    expect(await db.outfits.count()).toBe(0);
    expect((await db.wearHistory.toArray())[0]!.clothingIds).toEqual([]);
  });
  it("rolls back a failed wear transaction without partial updates", async () => {
    const db = database();
    await expect(markWorn("absent", db)).rejects.toThrow();
    expect(await db.wearHistory.count()).toBe(0);
  });
});
describe("ZIP backup validation and restore", () => {
  it("roundtrips all four tables, original and processed images", async () => {
    const db = database();
    await db.clothes.put(
      item("top", "Áo", { processedImage: item("other", "Áo").image }),
    );
    const outfit = generateOutfits(await db.clothes.toArray(), {
      style: "Tối giản",
      occasion: "Hằng ngày",
      season: "Quanh năm",
    })[0]!;
    await db.outfits.put(outfit);
    await markWorn(outfit.id, db);
    await db.settings.put({ key: "example", value: true });
    const data = await readBackup(await exportBackup(db));
    const target = database();
    await restoreBackup(data, "replace", target);
    expect(await target.clothes.count()).toBe(1);
    expect(await target.outfits.count()).toBe(1);
    expect(await target.wearHistory.count()).toBe(1);
    expect((await target.settings.get("example"))!.value).toBe(true);
    expect((await target.clothes.get("top"))!.processedImage!.size).toBe(8);
  });
  it("merge keeps existing edits, replace deletes old entries", async () => {
    const source = database(),
      target = database();
    await source.clothes.put(item("top", "Áo", { name: "Backup" }));
    await target.clothes.bulkPut([
      item("top", "Áo", { name: "Local" }),
      item("old", "Quần"),
    ]);
    const data = await readBackup(await exportBackup(source));
    await restoreBackup(data, "merge", target);
    expect((await target.clothes.get("top"))!.name).toBe("Local");
    expect(await target.clothes.count()).toBe(2);
    await restoreBackup(data, "replace", target);
    expect((await target.clothes.get("top"))!.name).toBe("Backup");
    expect(await target.clothes.get("old")).toBeUndefined();
  });
  async function corrupt(
    change: (meta: Record<string, any>, zip: JSZip) => void,
  ) {
    const db = database();
    await db.clothes.put(item("top", "Áo"));
    const zip = await JSZip.loadAsync(
      await (await exportBackup(db)).arrayBuffer(),
    );
    const meta = JSON.parse(await zip.file("manifest.json")!.async("string"));
    change(meta, zip);
    zip.file("manifest.json", JSON.stringify(meta));
    return readBackup(await zip.generateAsync({ type: "blob" }));
  }
  it("rejects unsupported schema versions", async () => {
    await expect(corrupt((meta) => (meta.schemaVersion = 999))).rejects.toThrow(
      "Phiên bản",
    );
  });
  it("rejects malformed metadata, invalid categories and duplicate IDs", async () => {
    await expect(
      corrupt((meta) => (meta.clothes[0].category = "Fake")),
    ).rejects.toThrow();
    await expect(
      corrupt((meta) => (meta.clothes[0].favorite = "yes")),
    ).rejects.toThrow();
    await expect(
      corrupt((meta) => meta.clothes.push(meta.clothes[0])),
    ).rejects.toThrow("trùng");
  });
  it("rejects missing images, path traversal and invalid image content", async () => {
    await expect(
      corrupt((_, zip) => zip.remove("images/top.original")),
    ).rejects.toThrow("thiếu ảnh");
    await expect(
      corrupt((meta) => (meta.clothes[0].image.path = "../image.png")),
    ).rejects.toThrow("Đường dẫn");
    await expect(
      corrupt((_, zip) => zip.file("images/top.original", "<script/>")),
    ).rejects.toThrow("ảnh không hợp lệ");
  });
  it("rejects dangling outfit references", async () => {
    await expect(
      corrupt((meta) => {
        meta.outfits = generateOutfits([item("absent", "Đầm")], {
          style: "Tối giản",
          occasion: "Hằng ngày",
          season: "Quanh năm",
        });
      }),
    ).rejects.toThrow("không tồn tại");
  });
  it("rejects arbitrary ZIPs and malformed JSON", async () => {
    const zip = new JSZip();
    zip.file("other.txt", "text");
    await expect(
      readBackup(await zip.generateAsync({ type: "blob" })),
    ).rejects.toThrow("manifest");
    zip.file("manifest.json", "{");
    await expect(
      readBackup(await zip.generateAsync({ type: "blob" })),
    ).rejects.toThrow();
  });
});
describe("restore atomicity", () => {
  it("rolls back replacement when a record cannot be written", async () => {
    const db = database();
    await db.clothes.put(item("existing", "Áo"));
    await expect(
      restoreBackup(
        {
          clothes: [{ ...item("broken", "Áo"), id: undefined } as any],
          outfits: [],
          wearHistory: [],
          settings: [],
        },
        "replace",
        db,
      ),
    ).rejects.toThrow();
    expect(await db.clothes.count()).toBe(1);
    expect((await db.clothes.get("existing"))!.name).toBe("existing");
  });
});

describe("restore through Vue reactive state", () => {
  it.each([1, 100])(
    "restores %i ZIP records with intact Blob images in Merge and Replace",
    async (count) => {
      const { ref, reactive, isProxy, toRaw } = await import("vue");
      const { makeBackupZip } = await import("./backup-fixture");
      const image = item("image", "Áo").image;
      const bytes = new Uint8Array(await image.arrayBuffer());
      const zip = await makeBackupZip(count, bytes, image.type);
      const parsed = await readBackup(new Blob([new Uint8Array(zip)]));
      const pending = ref(parsed);
      expect(isProxy(parsed)).toBe(false);
      expect(isProxy(pending.value.clothes[0])).toBe(true);
      expect(isProxy(pending.value.clothes[0]!.styles)).toBe(true);
      expect(() => structuredClone(pending.value.clothes[0])).toThrow();
      expect(() =>
        structuredClone(pending.value.clothes[0]!.image),
      ).not.toThrow();
      // Explicit nested proxies survive a shallow toRaw and must be handled too.
      toRaw(pending.value.clothes[0]!).styles = reactive(["Tối giản"]);
      for (const mode of ["merge", "replace"] as const) {
        const target = database();
        await target.clothes.bulkPut([
          item("restore-001", "Áo", { name: "Local edit" }),
          item("local-only", "Quần"),
        ]);
        await restoreBackup(pending.value, mode, target);
        expect(await target.clothes.count()).toBe(
          count + (mode === "merge" ? 1 : 0),
        );
        expect((await target.clothes.get("restore-001"))!.name).toBe(
          mode === "merge" ? "Local edit" : "Món đồ backup 1",
        );
        const restored = await target.clothes.get(
          count > 1 ? "restore-100" : "restore-001",
        );
        expect(restored!.image).toBeInstanceOf(Blob);
        expect(new Uint8Array(await restored!.image.arrayBuffer())).toEqual(
          bytes,
        );
        target.close();
        await target.open();
        expect(await target.clothes.count()).toBe(
          count + (mode === "merge" ? 1 : 0),
        );
      }
    },
  );
  it("normalizes records in all four tables and preserves related data", async () => {
    const { reactive, ref } = await import("vue");
    const source = database();
    await source.clothes.put(item("top", "Áo"));
    const outfit = generateOutfits(await source.clothes.toArray(), {
      style: "Tối giản",
      occasion: "Hằng ngày",
      season: "Quanh năm",
    })[0]!;
    await source.outfits.put(outfit);
    await markWorn(outfit.id, source);
    await source.settings.put({ key: "lastBackup", value: "2026-12-11" });
    const pending = ref(await readBackup(await exportBackup(source)));
    pending.value.outfits[0]!.clothingIds = reactive(["top"]);
    pending.value.wearHistory[0]!.clothingIds = reactive(["top"]);
    const target = database();
    await restoreBackup(pending.value, "replace", target);
    expect(await target.clothes.count()).toBe(1);
    expect(await target.outfits.count()).toBe(1);
    expect(await target.wearHistory.count()).toBe(1);
    expect((await target.settings.get("lastBackup"))!.value).toBe("2026-12-11");
  });
  it.each(["merge", "replace"] as const)(
    "rolls back %s after an earlier write succeeds and a later record fails",
    async (mode) => {
      const { reactive } = await import("vue");
      const target = database();
      await target.clothes.put(item("existing", "Áo"));
      await target.settings.put({ key: "keep", value: true });
      const payload = reactive({
        clothes: [
          item("first", "Áo"),
          { ...item("bad", "Áo"), id: undefined } as any,
        ],
        outfits: [],
        wearHistory: [],
        settings: [],
      });
      await expect(restoreBackup(payload, mode, target)).rejects.toThrow();
      expect((await target.clothes.toArray()).map((c) => c.id)).toEqual([
        "existing",
      ]);
      expect((await target.settings.get("keep"))!.value).toBe(true);
    },
  );
});

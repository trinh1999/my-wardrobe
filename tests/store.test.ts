import { beforeEach, afterAll, describe, it, expect, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { reactive } from "vue";
import { useWardrobe } from "../src/stores/wardrobe";
import { db } from "../src/services/database";
import { item } from "./fixtures";
import { generateOutfits } from "../src/services/recommendation";
beforeEach(async () => {
  setActivePinia(createPinia());
  await db.open();
  await db.transaction("rw", db.tables, async () => {
    for (const table of db.tables) await table.clear();
  });
});
afterAll(async () => {
  await db.delete();
});
describe("Pinia persistence boundary", () => {
  it("saves Vue reactive drafts and outfits as plain IndexedDB records", async () => {
    const store = useWardrobe(),
      draft = reactive(item("top", "Áo"));
    expect(await store.saveClothes([draft])).toBe(true);
    const outfit = reactive(
      generateOutfits(store.clothes, {
        style: "Tối giản",
        occasion: "Hằng ngày",
        season: "Quanh năm",
      })[0]!,
    );
    expect(await store.saveOutfit(outfit)).toBe(true);
    expect(await db.clothes.count()).toBe(1);
    expect(await db.outfits.count()).toBe(1);
    expect(store.clothes[0]!.styles).toEqual(["Tối giản"]);
  });
  it("reports quota errors and never claims a failed write succeeded", async () => {
    const store = useWardrobe(),
      spy = vi
        .spyOn(db.clothes, "bulkPut")
        .mockRejectedValueOnce(new DOMException("full", "QuotaExceededError"));
    expect(await store.saveClothes([item("top", "Áo")])).toBeUndefined();
    expect(store.toastError).toBe(true);
    expect(store.toast).toContain("Bộ nhớ thiết bị đã đầy");
    expect(await db.clothes.count()).toBe(0);
    spy.mockRestore();
  });
});

it("refreshes images after restore even when record metadata matches", async () => {
  const store = useWardrobe();
  await store.saveClothes([item("top", "Áo")]);
  const previous = store.clothes[0]!.image.size;
  await db.clothes.update("top", {
    image: new Blob(["changed image bytes"], { type: "image/png" }),
  });
  await store.refresh();
  expect(store.clothes[0]!.image.size).not.toBe(previous);
});

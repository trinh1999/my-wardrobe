import { defineStore } from "pinia";
import { ref, toRaw } from "vue";
import {
  db,
  deleteClothing,
  markWorn,
  friendlyError,
} from "../services/database";
import type { Clothing, Outfit } from "../types";
export const useWardrobe = defineStore("wardrobe", () => {
  const clothes = ref<Clothing[]>([]),
    outfits = ref<Outfit[]>([]),
    loading = ref(true),
    error = ref("");
  const toast = ref(""),
    toastError = ref(false);
  let timer: ReturnType<typeof setTimeout>;
  function notify(message: string, isError = false) {
    toast.value = message;
    toastError.value = isError;
    clearTimeout(timer);
    timer = setTimeout(() => (toast.value = ""), 5000);
  }
  async function refresh(includeClothes = true) {
    try {
      const data = await db.transaction(
        "r",
        db.clothes,
        db.outfits,
        async () => ({
          clothes: includeClothes
            ? await db.clothes.orderBy("createdAt").reverse().toArray()
            : undefined,
          outfits: await db.outfits.orderBy("createdAt").reverse().toArray(),
        }),
      );
      if (data.clothes) clothes.value = data.clothes;
      outfits.value = data.outfits;
      error.value = "";
    } catch (e) {
      error.value = friendlyError(e);
      throw e;
    } finally {
      loading.value = false;
    }
  }
  async function run<T>(
    action: () => Promise<T>,
    success?: string,
    includeClothes = true,
  ): Promise<T | undefined> {
    try {
      const result = await action();
      await refresh(includeClothes);
      if (success) notify(success);
      return result;
    } catch (e) {
      notify(friendlyError(e), true);
      return undefined;
    }
  }
  async function saveClothes(items: Clothing[]) {
    return run(async () => {
      await db.transaction("rw", db.clothes, () =>
        db.clothes.bulkPut(
          items.map((item) => ({
            ...toRaw(item),
            styles: [...item.styles],
            seasons: [...item.seasons],
            occasions: [...item.occasions],
          })),
        ),
      );
      return true;
    }, "Đã lưu vào tủ đồ của bạn.");
  }
  async function removeClothing(id: string) {
    return run(async () => {
      await deleteClothing(id);
      return true;
    }, "Đã xóa món đồ.");
  }
  async function toggleFavorite(item: Clothing) {
    await run(async () => {
      await db.clothes.update(item.id, {
        favorite: !item.favorite,
        updatedAt: new Date().toISOString(),
      });
      return true;
    });
  }
  async function saveOutfit(outfit: Outfit) {
    return run(
      async () => {
        await db.outfits.put({
          ...toRaw(outfit),
          clothingIds: [...outfit.clothingIds],
          reasons: [...outfit.reasons],
          missing: [...outfit.missing],
          updatedAt: new Date().toISOString(),
        });
        return true;
      },
      "Đã lưu outfit yêu thích.",
      false,
    );
  }
  async function removeOutfit(id: string) {
    return run(
      async () => {
        await db.outfits.delete(id);
        return true;
      },
      "Đã xóa outfit.",
      false,
    );
  }
  async function worn(id: string) {
    await run(async () => {
      await markWorn(id);
      return true;
    }, "Đã ghi nhận lần mặc và cập nhật từng món đồ.");
  }
  return {
    clothes,
    outfits,
    loading,
    error,
    toast,
    toastError,
    notify,
    refresh,
    run,
    saveClothes,
    removeClothing,
    toggleFavorite,
    saveOutfit,
    removeOutfit,
    worn,
  };
});

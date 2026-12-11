import type { Clothing, Category } from "../src/types";
export function item(
  id: string,
  category: Category,
  extra: Partial<Clothing> = {},
): Clothing {
  return {
    id,
    name: id,
    category,
    subcategory: "",
    image: new Blob([new Uint8Array([0x89, 80, 78, 71, 13, 10, 26, 10])], {
      type: "image/png",
    }),
    color: "#222222",
    secondaryColor: "",
    pattern: "Trơn",
    material: "Cotton",
    styles: ["Tối giản"],
    seasons: ["Quanh năm"],
    occasions: ["Hằng ngày"],
    formality: 1,
    notes: "",
    favorite: false,
    wearCount: 0,
    createdAt: "2026-12-10T00:00:00.000Z",
    updatedAt: "2026-12-10T00:00:00.000Z",
    ...extra,
  };
}
export function wardrobe() {
  return [
    item("top1", "Áo"),
    item("top2", "Áo", { color: "#bba589" }),
    item("top3", "Áo", { color: "#8b9d83" }),
    item("bottom1", "Quần"),
    item("bottom2", "Váy"),
    item("dress", "Đầm"),
    item("shoe1", "Giày dép"),
    item("shoe2", "Giày dép"),
    item("bag", "Túi xách"),
    item("coat", "Áo khoác"),
  ];
}

// Historical v1 backups may contain partial outfits; persistence tests must retain that coverage.
export function legacyOutfits(
  clothes: Clothing[],
  _options?: unknown,
): import("../src/types").Outfit[] {
  const now = new Date().toISOString();
  return [
    {
      id: crypto.randomUUID(),
      name: "Outfit v1",
      clothingIds: clothes.map((c) => c.id),
      score: 80,
      reasons: ["Dữ liệu lịch sử"],
      tips: "Ghi chú cũ",
      missing: [],
      notes: "",
      wearCount: 0,
      createdAt: now,
      updatedAt: now,
    },
  ];
}

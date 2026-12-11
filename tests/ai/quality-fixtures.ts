import type { Clothing, RecommendationOptions } from "../../src/types";
import { item } from "../fixtures";
function outfitCase(
  name: string,
  topName: string,
  bottomCategory: Clothing["category"],
  style = "Tối giản",
  occasion = "Hằng ngày",
  season = "Quanh năm",
  pattern = "Trơn",
) {
  const common = {
    styles: [style],
    occasions: [occasion],
    seasons: [season],
    formality: occasion === "Dự tiệc" ? 3 : occasion === "Đi làm" ? 2 : 1,
  };
  const clothes = [
    item("top", "Áo", { ...common, name: topName, color: "#ffffff", pattern }),
    item("bottom", bottomCategory, {
      ...common,
      name: bottomCategory === "Váy" ? "Chân váy công sở" : "Quần phù hợp",
      color: "#222222",
    }),
    item("shoe", "Giày dép", { ...common, name: "Giày trung tính" }),
    item("sports-bag", "Túi xách", {
      styles: ["Năng động"],
      occasions: ["Vận động"],
      formality: 1,
      color: "#ff1100",
      pattern: "Caro",
    }),
    item("wrong-season", "Áo khoác", {
      ...common,
      seasons: [season === "Mùa lạnh" ? "Mùa nóng" : "Mùa lạnh"],
      name: "Áo khoác sai mùa",
      pattern: "Hoa",
    }),
  ];
  return {
    name,
    clothes,
    options: {
      style,
      occasion,
      season,
      seed: 0,
    } satisfies RecommendationOptions,
  };
}
export const qualityCases = [
  outfitCase(
    "Sơ mi trắng + quần âu",
    "Sơ mi trắng",
    "Quần",
    "Thanh lịch",
    "Đi làm",
  ),
  outfitCase("Áo thun + jeans", "Áo thun", "Quần", "Casual"),
  outfitCase("Chân váy công sở", "Sơ mi gọn", "Váy", "Thanh lịch", "Đi làm"),
  {
    ...outfitCase("Đầm dự tiệc", "unused", "Quần", "Thanh lịch", "Dự tiệc"),
    clothes: [
      item("dress", "Đầm", {
        name: "Đầm dự tiệc",
        styles: ["Thanh lịch"],
        occasions: ["Dự tiệc"],
        formality: 3,
      }),
      item("shoe", "Giày dép", {
        name: "Giày tiệc",
        styles: ["Thanh lịch"],
        occasions: ["Dự tiệc"],
        formality: 3,
      }),
      item("sports-bag", "Túi xách", { occasions: ["Vận động"], formality: 1 }),
    ],
  },
  outfitCase("Mùa đông", "Áo len", "Quần", "Tối giản", "Hằng ngày", "Mùa lạnh"),
  outfitCase("Mùa hè", "Áo linen", "Quần", "Casual", "Đi chơi", "Mùa nóng"),
  outfitCase(
    "Nhiều họa tiết",
    "Áo hoa làm điểm nhấn",
    "Váy",
    "Casual",
    "Đi chơi",
    "Quanh năm",
    "Hoa",
  ),
  outfitCase(
    "Thể thao",
    "Áo vận động",
    "Quần",
    "Năng động",
    "Vận động",
    "Mùa nóng",
  ),
  outfitCase("Tối giản", "Áo trắng trơn", "Quần"),
  outfitCase("Hàn Quốc", "Sơ mi Hàn Quốc", "Váy", "Hàn Quốc", "Đi chơi"),
];

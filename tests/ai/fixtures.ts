import type {
  ClothingAnalysis,
  StylistLook,
  StylistOptions,
} from "../../src/services/ai/types";
export const analysis: ClothingAnalysis = {
  name: "Áo sơ mi trắng",
  category: "Áo",
  subcategory: "Sơ mi",
  color: "#ffffff",
  secondaryColor: "",
  pattern: "Trơn",
  material: "Cotton ước tính",
  materialUncertain: true,
  cut: "Thẳng",
  fit: "Vừa",
  length: "Ngang hông",
  neckline: "Cổ bẻ",
  sleeves: "Dài tay",
  styles: ["Thanh lịch"],
  formality: 2,
  seasons: ["Quanh năm"],
  occasions: ["Đi làm"],
  highlights: ["Cổ đứng"],
  description: "Áo trắng dễ phối công sở.",
  confidence: 0.86,
};
export const options: StylistOptions = {
  style: "Tối giản",
  occasion: "Hằng ngày",
  season: "Quanh năm",
  weather: "",
  request: "Phối đồ đơn giản",
};
export function look(ids = ["top", "bottom", "shoe"]): StylistLook {
  return {
    title: "Thanh lịch nhẹ nhàng",
    description: "Tổng thể cân bằng",
    itemIds: ids,
    anchorItemId: null,
    style: "Tối giản",
    occasion: "Hằng ngày",
    score: 86,
    colorHarmony: "Trung tính",
    silhouetteBalance: "Vừa vặn",
    styleConsistency: "Đồng nhất",
    occasionSuitability: "Phù hợp",
    reasons: ["Tỷ lệ cân đối"],
    stylingTips: ["Sơ vin nhẹ"],
    missingItems: [],
    warnings: [],
  };
}
export const envelope = (value: unknown) => ({
  candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] } }],
});

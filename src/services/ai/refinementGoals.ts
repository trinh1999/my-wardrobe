import type { RefinementPreferences } from "./types";
export const REFINEMENT_GOALS = [
  "keep",
  "accessories",
  "fashion",
  "creative",
  "custom",
] as const;
export const refinementGoals = [
  {
    id: "keep",
    title: "Giữ nguyên trang phục",
    description:
      "Giữ tất cả món; tập trung cách mặc và điều chỉnh các lớp đang có.",
  },
  {
    id: "accessories",
    title: "Hoàn thiện phụ kiện",
    description:
      "Giữ trang phục, cân nhắc túi, thắt lưng, kính, mũ và trang sức trong tủ.",
  },
  {
    id: "fashion",
    title: "Thời trang và có gu hơn",
    description:
      "Cân bằng tỷ lệ, điểm nhấn, phụ kiện và layering phù hợp thời tiết.",
  },
  {
    id: "creative",
    title: "Phá cách, cá tính hơn",
    description:
      "Tương phản màu, texture hoặc phom có chủ đích, vẫn đúng hoàn cảnh.",
  },
  {
    id: "custom",
    title: "Theo yêu cầu riêng",
    description: "Mô tả điều bạn muốn cải thiện hoặc tránh trong ô bên dưới.",
  },
] as const;
export const STYLING_ACTION_TYPES = [
  "full_tuck",
  "french_tuck",
  "half_tuck",
  "untucked",
  "sleeve_roll",
  "cuff_roll",
  "layering",
  "belt_placement",
  "jacket_open",
  "jacket_closed",
  "bag_styling",
  "jewelry_styling",
  "color_accent",
  "footwear_styling",
] as const;
export function normalizeRefinement(
  value: Partial<RefinementPreferences> = {},
): RefinementPreferences {
  const goal = value.goal ?? "fashion";
  const customRequest = (value.customRequest ?? "")
    .normalize("NFC")
    .trim()
    .replace(/\s+/g, " ");
  if (!REFINEMENT_GOALS.includes(goal))
    throw new Error("Mục tiêu nâng cao không hợp lệ.");
  if (customRequest.length > 1000)
    throw new Error("Yêu cầu nâng cao tối đa 1.000 ký tự.");
  if (goal === "custom" && !customRequest)
    throw new Error("Hãy nhập yêu cầu riêng trước khi hoàn thiện outfit.");
  return { goal, customRequest, keepAnchor: value.keepAnchor ?? true };
}
export function refinementConstraints(request: string) {
  const s = request
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .toLowerCase();
  return {
    noTuck:
      /(?:khong(?: muon| thich)?|tranh)\s+(?:so vin|dong thung)|(?:no|avoid|don't|do not)\s+tuck/.test(
        s,
      ),
    noHeels:
      /(?:khong(?: muon| thich)?|tranh)\s+(?:(?:mang|di|dung)\s+)?(?:giay\s+)?cao got|(?:no|avoid)\s+(?:high\s+)?heels/.test(
        s,
      ),
  };
}

import type { Clothing } from "../../types";
import type { StylistResponse } from "./types";
const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const categories: Record<string, RegExp> = {
  "Túi xách": /tui|tote|bag|clutch/,
  "Giày dép": /giay|dep|sneaker|boot|sandal/,
  "Áo khoác": /ao khoac|blazer|cardigan/,
  "Phụ kiện": /phu kien|that lung|khan|mu |trang suc|vong|kinh/,
  Áo: /ao |so mi|shirt/,
  Váy: /chan vay/,
  Đầm: /dam |dress/,
  Quần: /quan |jeans/,
};
function colorMatches(q: string, color: string) {
  const [r = 0, g = 0, b = 0] =
    color
      .replace("#", "")
      .match(/../g)
      ?.map((v) => parseInt(v, 16)) ?? [];
  const choices: [RegExp, boolean][] = [
    [/đen|\bden\b|black/, Math.max(r, g, b) < 80],
    [/trắng|\btrang\b|white/, Math.min(r, g, b) > 210],
    [/navy/, b > r && b >= g && Math.max(r, g, b) < 145],
    [/xanh dương|xanh duong|blue/, b > r && b >= g],
    [/xanh lá|xanh la|olive|green/, g > r && g >= b],
    [/đỏ|\bmau do\b|red/, r > g * 1.2 && r > b * 1.1],
    [/nâu|\bnau\b|brown/, r > g && g > b && r < 210],
    [/màu be|mau be|beige|kem|cream/, r >= g && g >= b && r > 160],
    [
      /xám|\bxam\b|grey|gray/,
      Math.max(r, g, b) - Math.min(r, g, b) < 35 &&
        Math.max(r, g, b) > 70 &&
        Math.min(r, g, b) < 215,
    ],
  ];
  return choices.every(([re, match]) => !re.test(q) || match);
}
export function ownedMatches(requested: string, clothes: Clothing[]) {
  const q = normalize(requested),
    exact = clothes.filter(
      (c) => q.includes(normalize(c.name)) || normalize(c.name).includes(q),
    );
  if (exact.length) return exact;
  const category = Object.entries(categories).find(([, re]) => re.test(q))?.[0];
  if (!category) return [];
  return clothes.filter(
    (c) =>
      c.category === category &&
      colorMatches(requested.toLocaleLowerCase(), c.color) &&
      (!/tote/.test(q) || /tote/.test(normalize(c.name + " " + c.subcategory))),
  );
}
export function reconcileMissing(
  response: StylistResponse,
  clothes: Clothing[],
  complete: boolean,
) {
  const suggestions: Record<
    string,
    { requested: string; itemIds: string[] }[]
  > = {};
  for (const look of response.outfits) {
    const entries: { requested: string; itemIds: string[] }[] = [];
    look.missingItems = look.missingItems.filter((requested) => {
      const matches = ownedMatches(requested, clothes);
      if (!matches.length) return true;
      entries.push({
        requested,
        itemIds: matches.map((c) => c.id).slice(0, 100),
      });
      return false;
    });
    if (entries.length)
      look.warnings.push(
        "Đã tìm thấy món tương đương trong toàn bộ tủ; xem gợi ý đang sở hữu. Chưa tự thêm vì cần đánh giá tổng thể.",
      );
    if (look.missingItems.length)
      look.warnings.push(
        complete
          ? "Chưa tìm thấy món tương đương theo hồ sơ hiện có; hãy kiểm tra trước khi mua."
          : "Chưa xét hết hồ sơ trong lượt này; không thể khẳng định món gợi ý chưa có trong tủ.",
      );
    suggestions[[...look.itemIds].sort().join("|")] = entries;
  }
  return suggestions;
}

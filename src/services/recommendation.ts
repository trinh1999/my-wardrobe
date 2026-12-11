import { diverse } from "./outfitDiversity";
import type { Clothing, Outfit, RecommendationOptions } from "../types";

function hue(hex: string) {
  const rgb = hex
    .replace("#", "")
    .match(/.{2}/g)
    ?.map((x) => parseInt(x, 16) / 255) ?? [0, 0, 0];
  const [r, g, b] = rgb as [number, number, number];
  const max = Math.max(r, g, b),
    min = Math.min(r, g, b),
    d = max - min;
  const h = !d
    ? 0
    : max === r
      ? ((g - b) / d + 6) % 6
      : max === g
        ? (b - r) / d + 2
        : (r - g) / d + 4;
  return { hue: h * 60, saturation: max ? d / max : 0, light: (max + min) / 2 };
}
export function colorHarmony(a: string, b: string) {
  const ca = hue(a),
    cb = hue(b);
  if (
    ca.saturation < 0.22 ||
    cb.saturation < 0.22 ||
    ca.light < 0.16 ||
    cb.light < 0.16
  )
    return { score: 10, reason: "Màu trung tính tạo sự cân bằng, dễ kết hợp." };
  const delta = Math.abs(ca.hue - cb.hue),
    distance = Math.min(delta, 360 - delta);
  if (distance <= 45)
    return {
      score: 10,
      reason: "Các màu tương đồng mang lại tổng thể hài hòa.",
    };
  if (distance >= 150)
    return { score: 8, reason: "Cặp màu bổ túc tạo điểm nhấn tương phản." };
  return { score: 2, reason: "Dùng phụ kiện trung tính để cân bằng màu sắc." };
}
function matches(values: string[], wanted: string, all = "") {
  return (
    !wanted ||
    !values.length ||
    values.includes(wanted) ||
    (!!all && values.includes(all))
  );
}
export function evaluateOutfit(
  items: Clothing[],
  options: RecommendationOptions,
) {
  const reasons = new Set<string>();
  let score = 48;
  const n = items.length || 1;
  score +=
    (items.filter((c) => matches(c.styles, options.style)).length / n) * 12;
  score +=
    (items.filter((c) => matches(c.occasions, options.occasion)).length / n) *
    12;
  score +=
    (items.filter((c) => matches(c.seasons, options.season, "Quanh năm"))
      .length /
      n) *
    10;
  if (options.style && items.every((c) => c.styles.includes(options.style)))
    reasons.add(`Phong cách ${options.style.toLowerCase()} nhất quán.`);
  if (
    options.occasion &&
    items.every((c) => c.occasions.includes(options.occasion))
  )
    reasons.add(`Phù hợp với hoàn cảnh ${options.occasion.toLowerCase()}.`);
  if (items.every((c) => matches(c.seasons, options.season, "Quanh năm")))
    reasons.add("Mùa sử dụng phù hợp với lựa chọn của bạn.");
  let harmony = 0,
    pairs = 0;
  for (let i = 0; i < items.length; i++)
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i]!,
        b = items[j]!;
      const color = colorHarmony(a.color, b.color);
      // Secondary colors contribute without overwhelming the main color.
      harmony +=
        (color.score +
          (a.secondaryColor
            ? colorHarmony(a.secondaryColor, b.color).score
            : color.score)) /
        2;
      pairs++;
      reasons.add(color.reason);
    }
  score += pairs ? harmony / pairs : 4;
  const patterned = items.filter((c) => c.pattern !== "Trơn").length;
  score += patterned <= 1 ? 5 : -6 * (patterned - 1);
  if (patterned <= 1) reasons.add("Họa tiết tiết chế giúp tổng thể gọn gàng.");
  const range = items.length
    ? Math.max(...items.map((c) => c.formality)) -
      Math.min(...items.map((c) => c.formality))
    : 0;
  score += range <= 1 ? 3 : -range * 3;
  const targetFormality =
    options.occasion === "Dự tiệc" ? 3 : options.occasion === "Đi làm" ? 2 : 1;
  if (options.occasion)
    score -=
      (items.reduce(
        (sum, c) => sum + Math.abs(c.formality - targetFormality),
        0,
      ) /
        n) *
      3;
  if (items.some((c) => !matches(c.seasons, options.season, "Quanh năm")))
    reasons.add("Có món chưa khớp mùa; cân nhắc độ dày trước khi mặc.");
  const styleMismatch = items.filter(
    (c) => c.styles.length && !matches(c.styles, options.style),
  ).length;
  score -= styleMismatch * 9;
  const fits = items
    .filter((c) => ["Áo", "Quần", "Váy"].includes(c.category))
    .map((c) => (c.profile?.fit ?? c.ai?.data.fit ?? "").toLowerCase());
  if (fits.length === 2 && fits.every((f) => /rộng|oversize/.test(f))) {
    score -= 9;
    reasons.add("Cả hai phần đều rộng; thử sơ vin để cân bằng tỷ lệ.");
  }
  if (items.some((c) => !isSeasonCompatible(c, options.season))) score -= 30;
  if (outfitViolations(items, options).length) score -= 20;
  return {
    score: Math.max(0, Math.min(100, Math.round(score))),
    reasons: [...reasons].slice(0, 5),
  };
}
export function isSeasonCompatible(item: Clothing, season: string) {
  return (
    !season ||
    season === "Quanh năm" ||
    !item.seasons.length ||
    item.seasons.includes("Quanh năm") ||
    item.seasons.includes(season)
  );
}
export function outfitViolations(
  items: Clothing[],
  options: RecommendationOptions,
): string[] {
  const issues: string[] = [];
  const count = (category: string) =>
    items.filter((c) => c.category === category).length;
  if (
    count("Đầm")
      ? count("Đầm") !== 1 || count("Áo") + count("Quần") + count("Váy") > 0
      : count("Áo") !== 1 || count("Quần") + count("Váy") !== 1
  )
    issues.push("Thiếu hoặc xung đột phần trang phục chính");
  if (new Set(items.map((c) => c.id)).size !== items.length)
    issues.push("Trùng món đồ");
  if (items.some((c) => !isSeasonCompatible(c, options.season)))
    issues.push("Không phù hợp mùa");
  if (items.filter((c) => c.pattern !== "Trơn").length > 1)
    issues.push("Họa tiết cạnh tranh");
  if (
    items.filter((c) => {
      const color = hue(c.color);
      return color.saturation > 0.6 && color.light > 0.2 && color.light < 0.8;
    }).length > 2
  )
    issues.push("Quá nhiều màu nổi");
  if (
    ["Đi làm", "Dự tiệc"].includes(options.occasion) &&
    items.some((c) => c.occasions.includes("Vận động") && c.formality === 1)
  )
    issues.push("Đồ thể thao lệch hoàn cảnh");
  if (
    options.occasion === "Dự tiệc" &&
    items.some(
      (c) =>
        ["Áo", "Quần", "Váy", "Đầm"].includes(c.category) && c.formality < 2,
    )
  )
    issues.push("Thiếu độ trang trọng");
  if (
    Math.max(...items.map((c) => c.formality)) -
      Math.min(...items.map((c) => c.formality)) >
    1
  )
    issues.push("Độ trang trọng không đồng nhất");
  return issues;
}
export const MIN_OUTFIT_SCORE = 75;
export function generateOutfits(
  clothes: Clothing[],
  options: RecommendationOptions,
): Outfit[] {
  if (
    !clothes.length ||
    (options.anchorId && !clothes.some((c) => c.id === options.anchorId))
  )
    return [];
  const anchor = clothes.find((c) => c.id === options.anchorId);
  const rank = (c: Clothing) =>
    (matches(c.styles, options.style) ? 8 : 0) +
    (matches(c.occasions, options.occasion) ? 8 : 0) +
    (c.favorite ? 1 : 0);
  const eligible = clothes
    .filter((c) => isSeasonCompatible(c, options.season))
    .sort((a, b) => rank(b) - rank(a) || a.id.localeCompare(b.id));
  const pool = (category: string) =>
    anchor?.category === category
      ? eligible.some((c) => c.id === anchor.id)
        ? [anchor]
        : []
      : eligible.filter((c) => c.category === category).slice(0, 12);
  const bases: Clothing[][] = [];
  for (const top of pool("Áo"))
    for (const bottom of [...pool("Quần"), ...pool("Váy")])
      bases.push([top, bottom]);
  for (const dress of pool("Đầm")) bases.push([dress]);
  // Missing bases produce an honest empty state, never a partial outfit dressed up as complete.
  const candidates: {
    items: Clothing[];
    evaluation: ReturnType<typeof evaluateOutfit>;
  }[] = [];
  for (const base of bases) {
    if (
      anchor &&
      ["Áo", "Quần", "Váy", "Đầm"].includes(anchor.category) &&
      !base.some((c) => c.id === anchor.id)
    )
      continue;
    const shoes = pool("Giày dép");
    for (const shoe of shoes.length ? shoes : [undefined]) {
      const complete = shoe ? [...base, shoe] : [...base];
      const variants: Clothing[][] = [complete];
      // Add optional pieces individually, choosing by full-look score, not rotating arbitrary slots.
      for (const category of ["Túi xách", "Phụ kiện", "Áo khoác"]) {
        if (
          category === "Áo khoác" &&
          options.season === "Mùa nóng" &&
          anchor?.category !== category
        )
          continue;
        for (const optional of pool(category).slice(0, 4))
          variants.push([...complete, optional]);
      }
      for (let items of variants) {
        if (anchor && !items.some((c) => c.id === anchor.id)) {
          if (
            ["Áo", "Quần", "Váy", "Đầm", "Giày dép"].includes(anchor.category)
          )
            continue;
          items = [
            ...items.filter((c) => c.category !== anchor.category),
            anchor,
          ];
        }
        if (outfitViolations(items, options).length) continue;
        const evaluation = evaluateOutfit(items, options);
        if (evaluation.score >= MIN_OUTFIT_SCORE)
          candidates.push({ items, evaluation });
      }
    }
  }
  const seen = new Set<string>();
  const unique = candidates
    .filter((c) => {
      const key = c.items
        .map((i) => i.id)
        .sort()
        .join("|");
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort(
      (a, b) =>
        b.evaluation.score - a.evaluation.score ||
        a.items.length - b.items.length,
    );
  // Regenerate only rotates tied-quality candidates; it never promotes a weaker outfit.
  const offset = Math.abs(options.seed ?? 0);
  const tied = unique.filter(
    (c) => c.evaluation.score === unique[0]?.evaluation.score,
  );
  if (tied.length && offset) {
    const shift = offset % tied.length;
    unique.splice(
      0,
      tied.length,
      ...tied.slice(shift),
      ...tied.slice(0, shift),
    );
  }
  const selected = diverse(unique, (c) => c.items, options);
  return selected.map((candidate, index) => {
    const now = new Date().toISOString();
    return {
      id: crypto.randomUUID(),
      name: `${options.style} · ${["Cân bằng", "Nhẹ nhàng", "Điểm nhấn", "Tự nhiên", "Gọn gàng"][index]}`,
      clothingIds: candidate.items.map((c) => c.id),
      ...candidate.evaluation,
      tips:
        options.occasion === "Đi làm"
          ? "Giữ phom đồ gọn gàng, thử sơ vin và phụ kiện tiết chế."
          : "Chọn một điểm nhấn, cân bằng tỷ lệ rộng và ôm khi thử trước gương.",
      missing: candidate.items.some((c) => c.category === "Giày dép")
        ? []
        : ["Giày dép phù hợp"],
      notes: "",
      wearCount: 0,
      createdAt: now,
      updatedAt: now,
    };
  });
}
export function replacementCandidates(
  items: Clothing[],
  outfit: Outfit,
  currentId: string,
) {
  const current = items.find((i) => i.id === currentId);
  return current
    ? items.filter(
        (i) =>
          i.category === current.category && !outfit.clothingIds.includes(i.id),
      )
    : [];
}

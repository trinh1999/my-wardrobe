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
  return {
    score: Math.max(0, Math.min(100, Math.round(score))),
    reasons: [...reasons].slice(0, 5),
  };
}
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
  const rank = (item: Clothing) =>
    (matches(item.styles, options.style) ? 4 : 0) +
    (matches(item.seasons, options.season, "Quanh năm") ? 4 : 0) +
    (matches(item.occasions, options.occasion) ? 4 : 0) -
    item.wearCount * 0.01;
  const sorted = [...clothes].sort(
    (a, b) => rank(b) - rank(a) || a.id.localeCompare(b.id),
  );
  const pool = (category: string) => {
    const items = sorted.filter((c) => c.category === category);
    if (anchor?.category === category) return [anchor];
    // Rotate the candidate window on regeneration, even for large wardrobes.
    const offset = Math.abs(options.seed ?? 0) % (items.length || 1);
    return [...items.slice(offset), ...items.slice(0, offset)].slice(0, 10);
  };
  const tops = pool("Áo"),
    bottoms = [...pool("Quần"), ...pool("Váy")],
    dresses = pool("Đầm");
  const bases: Clothing[][] = [];
  for (const top of tops)
    for (const bottom of bottoms) bases.push([top, bottom]);
  for (const dress of dresses) bases.push([dress]);
  // Partial looks are honest about missing essentials.
  if (!bases.length) {
    const essentials =
      anchor && ["Áo", "Quần", "Váy", "Đầm"].includes(anchor.category)
        ? [anchor]
        : sorted
            .filter((c) => ["Áo", "Quần", "Váy", "Đầm"].includes(c.category))
            .slice(0, 10);
    for (const c of essentials) bases.push([c]);
    if (!bases.length && anchor) bases.push([anchor]);
    if (!bases.length) bases.push([sorted[0]!]);
  }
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
    for (let variant = 0; variant < 5; variant++) {
      const items = [...base];
      for (const category of ["Giày dép", "Túi xách", "Phụ kiện", "Áo khoác"]) {
        if (items.some((item) => item.category === category)) continue;
        const list = pool(category);
        if (
          !list.length ||
          (category === "Áo khoác" &&
            options.season === "Mùa nóng" &&
            anchor?.category !== category)
        )
          continue;
        if (
          (category === "Túi xách" || category === "Phụ kiện") &&
          variant === 4 &&
          anchor?.category !== category
        )
          continue;
        const chosen = list[(variant + (options.seed ?? 0)) % list.length]!;
        items.push(chosen);
      }
      if (anchor && !items.some((c) => c.id === anchor.id)) continue;
      candidates.push({ items, evaluation: evaluateOutfit(items, options) });
    }
  }
  const seen = new Set<string>();
  const unique = candidates.filter((c) => {
    const key = c.items
      .map((i) => i.id)
      .sort()
      .join("|");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  unique.sort((a, b) => b.evaluation.score - a.evaluation.score);
  const selected: typeof unique = [];
  while (unique.length && selected.length < 5) {
    unique.sort((a, b) => {
      const adjusted = (c: typeof a) =>
        c.evaluation.score -
        selected.reduce(
          (sum, s) =>
            sum +
            (c.items.filter((i) => s.items.some((j) => j.id === i.id)).length /
              Math.max(c.items.length, s.items.length)) *
              12,
          0,
        );
      return adjusted(b) - adjusted(a);
    });
    selected.push(unique.shift()!);
  }
  return selected.map((c, index) => {
    const has = (category: string) =>
      c.items.some((i) => i.category === category);
    const missing: string[] = [];
    if (!has("Đầm")) {
      if (!has("Áo")) missing.push("Áo phù hợp");
      if (!has("Quần") && !has("Váy")) missing.push("Quần hoặc váy");
    }
    if (!has("Giày dép")) missing.push("Giày dép phù hợp");
    const now = new Date().toISOString();
    return {
      id: crypto.randomUUID(),
      name: `${options.style} · ${["Nhẹ nhàng", "Cân bằng", "Điểm nhấn", "Tự nhiên", "Mới mẻ"][index]}`,
      clothingIds: c.items.map((i) => i.id),
      ...c.evaluation,
      tips:
        options.occasion === "Đi làm"
          ? "Giữ phom đồ gọn gàng, thử sơ vin và chọn phụ kiện tiết chế."
          : "Thử xắn nhẹ tay áo hoặc tạo một điểm nhấn nhỏ bằng phụ kiện sẵn có.",
      missing,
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

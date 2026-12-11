import type { Clothing, RecommendationOptions } from "../types";
const core = (items: Clothing[]) =>
  items.filter((c) => ["Áo", "Quần", "Váy", "Đầm"].includes(c.category));
function colorFamily(hex: string) {
  const rgb = hex
    .replace("#", "")
    .match(/../g)
    ?.map((c) => parseInt(c, 16)) ?? [0, 0, 0];
  const max = Math.max(...rgb),
    min = Math.min(...rgb),
    light = (max + min) / 2;
  if (max - min < 30)
    return light < 70
      ? "dark"
      : light > 210
        ? "white"
        : light > 145
          ? "light-grey"
          : "grey";
  return rgb.map((c) => Math.floor(c / 48)).join(",");
}
function visual(c: Clothing) {
  return JSON.stringify([
    c.category,
    c.subcategory.toLowerCase().trim(),
    colorFamily(c.color),
    c.secondaryColor ? colorFamily(c.secondaryColor) : "",
    c.pattern,
    c.profile?.fit ?? c.ai?.data.fit ?? "",
    c.profile?.silhouette ?? c.ai?.data.cut ?? "",
  ]);
}
export function nearDuplicate(
  a: Clothing[],
  b: Clothing[],
  options: Pick<RecommendationOptions, "anchorId">,
) {
  const ac = core(a),
    bc = core(b),
    anchor = a.find((c) => c.id === options.anchorId);
  if (anchor?.category === "Đầm") {
    if (!b.some((c) => c.id === anchor.id)) return false;
    const weight: Record<string, number> = {
      "Áo khoác": 1.5,
      "Giày dép": 0.5,
      "Túi xách": 1,
      "Phụ kiện": 0.75,
    };
    let changed = 0;
    for (const [cat, w] of Object.entries(weight)) {
      const x = a.find((c) => c.category === cat),
        y = b.find((c) => c.category === cat);
      if ((x ? visual(x) : "") !== (y ? visual(y) : "")) changed += w;
    }
    return changed < 1.2;
  }
  const signature = (items: Clothing[]) =>
    items
      .filter((c) => c.id !== options.anchorId)
      .map(visual)
      .sort()
      .join("|");
  const ids = (items: Clothing[]) =>
    items
      .map((c) => c.id)
      .sort()
      .join("|");
  return ids(ac) === ids(bc) || signature(ac) === signature(bc);
}
export function diverse<T>(
  values: T[],
  items: (value: T) => Clothing[],
  options: Pick<RecommendationOptions, "anchorId">,
  limit = 5,
) {
  const selected: T[] = [];
  for (const value of values) {
    if (
      !selected.some((other) =>
        nearDuplicate(items(value), items(other), options),
      )
    )
      selected.push(value);
    if (selected.length === limit) break;
  }
  return selected;
}

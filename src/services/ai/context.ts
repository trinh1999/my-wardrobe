import type { Clothing } from "../../types";
import type {
  AiModel,
  SmartClothingProfile,
  StylistOptions,
  StylistResponse,
} from "./types";
import { colorHarmony } from "../recommendation";
import { stylistPrompt } from "./prompts";
export const MODEL_CONTEXT_LIMIT: Record<AiModel, number> = {
  "gemini-3.5-flash-lite": 1048576,
  "gemini-3.8-flash": 1048576,
};
export const bytes = (value: string) => new TextEncoder().encode(value).length;
// Conservative local estimate for multilingual text, not Google's tokenizer or image-token count.
export const estimateTokens = (text: string) => Math.ceil(bytes(text) / 2);
const cut = (s: string, n = 80) => s.slice(0, n);
const tags = (values: string[], count = 6) =>
  values.slice(0, count).map((s) => cut(s, 50));
export function compactProfile(p: SmartClothingProfile, id: string) {
  const row: Record<string, unknown> = {
    id,
    name: cut(p.name, 120),
    category: p.category,
    c: p.color,
    f: p.formality,
    s: tags(p.styles),
    o: tags(p.occasions),
    sea: tags(p.seasons),
    p: p.pattern,
    src: p.source,
  };
  for (const [key, value] of Object.entries({
    sub: p.subcategory,
    c2: p.secondaryColor,
    pal: p.palette,
    u: p.undertone,
    mat: p.material,
    tex: p.texture,
    sil: p.silhouette,
    fit: p.fit,
    len: p.length,
    neck: p.neckline,
    slv: p.sleeves,
    role: p.layeringRole,
    w: p.visualWeight,
    hi: tags(p.highlights, 3),
    pair: tags(p.pairing, 3),
    avoid: tags(p.avoid, 3),
    conf: p.confidence,
  })) {
    if (
      value == null ||
      value === "" ||
      value === "Chưa rõ" ||
      (Array.isArray(value) && !value.length) ||
      (key === "pal" &&
        JSON.stringify(value) ===
          JSON.stringify([
            p.color,
            ...(p.secondaryColor ? [p.secondaryColor] : []),
          ]))
    )
      continue;
    row[key] = typeof value === "string" ? cut(value) : value;
  }
  return row;
}
function mappedOptions(options: StylistOptions, alias: Map<string, string>) {
  return {
    anchorId: options.anchorId ? alias.get(options.anchorId) : undefined,
    style: options.style,
    occasion: options.occasion,
    season: options.season,
    weather: options.weather.slice(0, 150),
    request: options.request.slice(0, 1000),
    creativity: options.creativity ?? "Thời trang",
    replacement: options.replacement
      ? {
          itemId: alias.get(options.replacement.itemId),
          outfit: {
            clothingIds: options.replacement.outfit.clothingIds.map((id) =>
              alias.get(id),
            ),
          },
        }
      : undefined,
    previousIds: options.previousIds
      ?.slice(0, 5)
      .map((ids) => ids.map((id) => alias.get(id)).filter(Boolean)),
  };
}
export function buildWardrobeContext(
  clothes: Clothing[],
  profiles: SmartClothingProfile[],
  options: StylistOptions,
  personalization: unknown,
  model: AiModel,
) {
  const sorted = [...profiles].sort((a, b) => a.id.localeCompare(b.id)),
    alias = new Map(sorted.map((p, i) => [p.id, `w${i + 1}`]));
  const reverse = new Map([...alias].map(([id, short]) => [short, id]));
  const choices = mappedOptions(options, alias);
  // Feedback is bounded by the caller. Replace identifiers with aliases or omit historical, deleted IDs.
  const preferences = JSON.parse(
    JSON.stringify(personalization, (key, value) =>
      key === "itemIds" && Array.isArray(value)
        ? value.map((id) => alias.get(String(id))).filter(Boolean)
        : typeof value === "string" && alias.has(value)
          ? alias.get(value)
          : value,
    ),
  );
  const tokens = Math.max(
    1024,
    Math.min(
      Number.isFinite(options.contextBudgetTokens)
        ? options.contextBudgetTokens!
        : 24000,
      24000,
      MODEL_CONTEXT_LIMIT[model] - 8192,
    ),
  );
  const budget = tokens * 2;
  const promptFor = (list: SmartClothingProfile[]) => {
    const rows = list.map((p) => compactProfile(p, alias.get(p.id)!));
    const defaults: Record<string, unknown> = {};
    for (const key of ["s", "o", "sea", "f", "p", "src"]) {
      const counts = new Map<string, number>();
      for (const row of rows) {
        const value = JSON.stringify(row[key]);
        if (value !== undefined)
          counts.set(value, (counts.get(value) ?? 0) + 1);
      }
      const common = [...counts].sort((a, b) => b[1] - a[1])[0];
      if (common && common[1] >= Math.max(3, Math.ceil(rows.length * 0.6))) {
        defaults[key] = JSON.parse(common[0]);
        for (const row of rows)
          if (JSON.stringify(row[key]) === common[0]) delete row[key];
      }
    }
    return stylistPrompt(
      rows,
      choices,
      preferences,
      {
        owned: clothes.length,
        included: list.length,
        complete: list.length === clothes.length,
      },
      undefined,
      defaults,
    );
  };
  let selected = sorted,
    prompt = promptFor(selected);
  if (bytes(prompt) > budget) {
    const required = new Set(
      [
        options.anchorId,
        ...(options.replacement?.outfit.clothingIds ?? []),
      ].filter(Boolean),
    );
    selected = sorted.filter((p) => required.has(p.id));
    const anchor = profiles.find((p) => p.id === options.anchorId),
      wanted = options.request.toLocaleLowerCase("vi");
    const rank = (p: SmartClothingProfile) =>
      (p.styles.includes(options.style) ? 4 : 0) +
      (p.occasions.includes(options.occasion) ? 4 : 0) +
      (p.seasons.includes(options.season) || p.seasons.includes("Quanh năm")
        ? 2
        : 0) +
      (wanted.includes(p.subcategory.toLowerCase()) && p.subcategory ? 3 : 0) +
      (anchor ? colorHarmony(anchor.color, p.color).score / 10 : 0);
    const pools = [...new Set(sorted.map((p) => p.category))].map((cat) =>
      sorted
        .filter((p) => p.category === cat && !required.has(p.id))
        .sort((a, b) => rank(b) - rank(a) || a.id.localeCompare(b.id)),
    );
    // Keep slots across categories, including accessories. Fill each category in ranked rounds.
    let used = bytes(promptFor(selected));
    for (
      let depth = 0;
      depth < Math.max(...pools.map((pool) => pool.length));
      depth++
    ) {
      for (const pool of pools) {
        const item = pool[depth];
        if (!item) continue;
        const cost =
          bytes(JSON.stringify(compactProfile(item, alias.get(item.id)!))) + 1;
        if (used + cost + 64 <= budget) {
          selected.push(item);
          used += cost;
        }
      }
    }
    prompt = promptFor(selected);
  }
  if (bytes(prompt) > budget || !selected.length)
    throw new Error(
      "Ngân sách context quá nhỏ cho yêu cầu và món bắt buộc. Hãy rút gọn yêu cầu hoặc tăng ngân sách.",
    );
  return {
    prompt,
    choices,
    selected: clothes.filter((c) => selected.some((p) => p.id === c.id)),
    profiles: selected,
    alias,
    reverse,
    complete: selected.length === clothes.length,
    estimatedTokens: estimateTokens(prompt),
    promptBytes: bytes(prompt),
  };
}
export function decodeResponse(
  value: unknown,
  reverse: Map<string, string>,
  allowed: Clothing[],
): unknown {
  let parsed: unknown = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value);
    } catch {
      throw new Error("AI trả JSON không hợp lệ. Chưa áp dụng outfit.");
    }
  }
  if (
    !parsed ||
    typeof parsed !== "object" ||
    !Array.isArray((parsed as StylistResponse).outfits)
  )
    return parsed;
  const owned = new Set(allowed.map((c) => c.id)),
    decode = (id: unknown) =>
      typeof id === "string"
        ? (reverse.get(id) ?? (owned.has(id) ? id : id))
        : id;
  return {
    ...parsed,
    outfits: (parsed as StylistResponse).outfits.map((o) => ({
      ...o,
      itemIds: Array.isArray(o.itemIds) ? o.itemIds.map(decode) : o.itemIds,
      anchorItemId: o.anchorItemId == null ? null : decode(o.anchorItemId),
    })),
  };
}

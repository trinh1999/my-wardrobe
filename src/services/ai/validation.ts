import { z } from "zod";
import {
  categories,
  patterns,
  seasons,
  styles,
  occasions,
  type Clothing,
} from "../../types";
import type {
  StylistOptions,
  StylistResponse,
  AiRequest,
  RefinementResponse,
  RefinementPreferences,
} from "./types";
import {
  REFINEMENT_GOALS,
  STYLING_ACTION_TYPES,
  normalizeRefinement,
  refinementConstraints,
} from "./refinementGoals";
import { ownedMatches } from "./missingItems";
import { generationSchema } from "./generationSchema";
const text = z.string().max(1500);
const lines = z.array(text).max(12);
export const analysisSchema = z.object({
  palette: z
    .array(z.string().regex(/^#[a-f0-9]{6}$/i))
    .max(6)
    .optional(),
  undertone: text.optional(),
  texture: text.optional(),
  silhouette: text.optional(),
  layeringRole: text.optional(),
  visualWeight: text.optional(),
  pairing: lines.optional(),
  avoid: lines.optional(),
  name: z.string().min(1).max(120),
  category: z.enum(categories),
  subcategory: text,
  color: z.string().regex(/^#[\da-f]{6}$/i),
  secondaryColor: z.string().regex(/^(|#[\da-f]{6})$/i),
  pattern: z.enum(patterns),
  material: text,
  materialUncertain: z.boolean(),
  cut: text,
  fit: text,
  length: text,
  neckline: text,
  sleeves: text,
  styles: z.array(z.enum(styles)).max(8),
  formality: z.number().int().min(1).max(3),
  seasons: z.array(z.enum(seasons)).max(4),
  occasions: z.array(z.enum(occasions)).max(5),
  highlights: lines,
  description: text,
  confidence: z.number().min(0).max(1),
});
export const lookSchema = z.object({
  title: z.string().min(1).max(120),
  description: text,
  itemIds: z.array(z.string().min(1).max(100)).min(1).max(8),
  anchorItemId: z.string().max(100).nullable(),
  style: text,
  occasion: text,
  score: z.number().min(0).max(100),
  colorHarmony: text,
  silhouetteBalance: text,
  styleConsistency: text,
  occasionSuitability: text,
  reasons: lines.min(1),
  stylingTips: lines,
  missingItems: lines,
  warnings: lines,
});
export const stylistSchema = z.object({
  outfits: z.array(lookSchema).max(5),
  explanation: text,
});
const ids = z.array(z.string().min(1).max(100)).max(8);
export const requestContextSchema = z.object({
  anchorId: z.string().min(1).max(100).optional(),
  request: z.string().max(1000),
  style: z.string().max(1500),
  occasion: z.string().max(1500),
  season: z.string().max(1500),
  weather: z.string().max(150),
  creativity: z.enum(["An toàn", "Thời trang", "Cá tính"]).optional(),
});
export const refinementOptionsSchema = z
  .object({
    goal: z.enum(REFINEMENT_GOALS),
    customRequest: z.string().max(1000),
    keepAnchor: z.boolean(),
  })
  .refine(
    (v) => v.goal !== "custom" || !!v.customRequest.trim(),
    "Yêu cầu riêng không được để trống.",
  );
export const stylingActionSchema = z.object({
  type: z.enum(STYLING_ACTION_TYPES),
  itemIds: ids.max(4),
  title: z.string().min(1).max(120),
  instruction: z.string().min(1).max(600),
  reason: z.string().min(1).max(400),
  condition: z.string().max(400),
  priority: z.number().int().min(1).max(3),
  alternativeGroup: z.string().min(1).max(80).nullable(),
});
const smartFields = {
  responseSchemaVersion: z.literal(2),
  refinementGoal: z.enum(REFINEMENT_GOALS),
  summary: z.string().min(1).max(600),
  stylingActions: z.array(stylingActionSchema).max(8),
  optionalAccessories: z
    .array(
      z.object({ itemId: z.string().min(1).max(100), reason: text.min(1) }),
    )
    .max(8),
  alternativeSuggestions: z
    .array(
      z.object({
        itemId: z.string().min(1).max(100),
        replacesItemId: z.string().min(1).max(100).nullable(),
        reason: text.min(1),
      }),
    )
    .max(6),
  visualFocus: lines,
  unavailableAccessories: lines,
};
const legacyRefinementSchema = z.object({
  originalItemIds: ids.min(1),
  refinedItemIds: ids.min(1),
  keptItemIds: ids,
  addedItemIds: ids,
  removedItemIds: ids,
  replacements: z
    .array(
      z.object({
        fromId: z.string().min(1).max(100),
        toId: z.string().min(1).max(100),
        reason: text.min(1),
      }),
    )
    .max(4),
  changeReasons: lines,
  visualAssessment: z.object({
    colorHarmony: text,
    silhouetteBalance: text,
    textureLayering: text,
    occasionSuitability: text,
  }),
  stylingTips: lines,
  accessorySuggestions: z
    .array(z.object({ itemId: z.string().min(1).max(100), reason: text }))
    .max(8),
  warnings: lines,
  verifiedImageIds: ids.min(1),
  score: z.number().min(0).max(100),
});
// Old saved outfits/ZIPs remain readable; new API/cache results must satisfy all v2 fields.
export const smartRefinementSchema = legacyRefinementSchema.extend(smartFields);
export const refinementSchema = legacyRefinementSchema
  .extend(z.object(smartFields).partial().shape)
  .refine(
    (v) =>
      v.responseSchemaVersion !== 2 ||
      smartRefinementSchema.safeParse(v).success,
    "Thiếu trường smart refinement schema 2.",
  );
export function jsonSchema(task: AiRequest["task"]) {
  const { $schema: _schema, ...schema } = z.toJSONSchema(
    task === "analysis"
      ? analysisSchema
      : task === "refinement"
        ? smartRefinementSchema
        : stylistSchema,
  );
  return generationSchema(schema);
}

export function validateRefinement(
  value: unknown,
  originalIds: string[],
  candidates: Clothing[],
  options: StylistOptions,
  imageIds: string[],
  preferences: Partial<RefinementPreferences> = {},
  wholeWardrobe: Clothing[] = candidates,
): RefinementResponse {
  const prefs = normalizeRefinement(preferences);
  const parsed = smartRefinementSchema.safeParse(parseJson(value));
  if (!parsed.success)
    throw new Error(
      "AI trả phân tích nâng cao sai định dạng. Bản gốc vẫn được giữ.",
    );
  const r = parsed.data;
  if (r.refinementGoal !== prefs.goal)
    throw new Error("AI trả kết quả không đúng mục tiêu nâng cao đã chọn.");
  const same = (a: string[], b: string[]) =>
    a.length === b.length &&
    [...a].sort().join("|") === [...b].sort().join("|");
  for (const list of [
    r.originalItemIds,
    r.refinedItemIds,
    r.keptItemIds,
    r.addedItemIds,
    r.removedItemIds,
    r.verifiedImageIds,
  ]) {
    if (new Set(list).size !== list.length)
      throw new Error("AI đã lặp món đồ trong phân tích nâng cao.");
    if (list.some((id) => !candidates.some((c) => c.id === id)))
      throw new Error("AI trả ID không tồn tại trong các món đang sở hữu.");
  }
  if (
    !same(r.originalItemIds, originalIds) ||
    !same(
      r.keptItemIds,
      originalIds.filter((id) => r.refinedItemIds.includes(id)),
    ) ||
    !same(
      r.addedItemIds,
      r.refinedItemIds.filter((id) => !originalIds.includes(id)),
    ) ||
    !same(
      r.removedItemIds,
      originalIds.filter((id) => !r.refinedItemIds.includes(id)),
    )
  )
    throw new Error("AI mô tả thay đổi không khớp outfit gốc.");
  if (r.verifiedImageIds.some((id) => !imageIds.includes(id)))
    throw new Error("AI đánh dấu kiểm tra ảnh chưa được gửi.");
  if (prefs.goal === "keep" && !same(r.refinedItemIds, originalIds))
    throw new Error(
      "Mục tiêu Giữ nguyên trang phục không được thêm, bỏ hoặc thay món.",
    );
  const accessory = (id: string) =>
    candidates.some(
      (c) => c.id === id && ["Túi xách", "Phụ kiện"].includes(c.category),
    );
  if (
    prefs.goal === "accessories" &&
    [...r.addedItemIds, ...r.removedItemIds].some((id) => !accessory(id))
  )
    throw new Error(
      "Mục tiêu Hoàn thiện phụ kiện chỉ được thay đổi túi hoặc phụ kiện.",
    );
  for (const s of r.optionalAccessories)
    if (!accessory(s.itemId) || r.refinedItemIds.includes(s.itemId))
      throw new Error(
        "Phụ kiện tùy chọn phải đang sở hữu và chưa được thêm vào outfit.",
      );
  for (const s of r.alternativeSuggestions)
    if (
      !candidates.some((c) => c.id === s.itemId) ||
      r.refinedItemIds.includes(s.itemId) ||
      (s.replacesItemId &&
        (!r.refinedItemIds.includes(s.replacesItemId) ||
          candidates.find((c) => c.id === s.itemId)?.category !==
            candidates.find((c) => c.id === s.replacesItemId)?.category))
    )
      throw new Error(
        "Gợi ý thay thế phải thuộc tủ, cùng danh mục và chưa phải món chính thức.",
      );
  if (
    r.unavailableAccessories.some((s) =>
      ownedMatches(s, wholeWardrobe).some((c) =>
        ["Túi xách", "Phụ kiện"].includes(c.category),
      ),
    )
  )
    throw new Error(
      "Phụ kiện AI báo chưa tìm thấy đang có trong tủ. Chưa áp dụng kết quả.",
    );
  const constraints = refinementConstraints(prefs.customRequest);
  if (
    constraints.noHeels &&
    r.refinedItemIds.some((id) => {
      const c = candidates.find((c) => c.id === id)!;
      const s = [c.name, c.subcategory, c.ai?.data.description]
        .join(" ")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();
      return c.category === "Giày dép" && /cao got|high heels|stiletto/.test(s);
    })
  )
    throw new Error("Kết quả chưa tuân thủ yêu cầu không mang giày cao gót.");
  const tuckTypes = ["full_tuck", "french_tuck", "half_tuck"];
  for (const action of r.stylingActions) {
    if (
      new Set(action.itemIds).size !== action.itemIds.length ||
      action.itemIds.some((id) => !r.refinedItemIds.includes(id))
    )
      throw new Error(
        "Hướng dẫn styling tham chiếu món không thuộc outfit nâng cao.",
      );
    if (constraints.noTuck && tuckTypes.includes(action.type))
      throw new Error("Hướng dẫn styling chưa tuân thủ yêu cầu không sơ vin.");
    const cats = action.itemIds.map(
      (id) => candidates.find((c) => c.id === id)!.category,
    );
    const roles: Record<string, string[]> = {
      full_tuck: ["Áo"],
      french_tuck: ["Áo"],
      half_tuck: ["Áo"],
      untucked: ["Áo"],
      sleeve_roll: ["Áo", "Áo khoác", "Đầm"],
      cuff_roll: ["Quần"],
      layering: ["Áo", "Áo khoác", "Đầm"],
      jacket_open: ["Áo khoác"],
      jacket_closed: ["Áo khoác"],
      bag_styling: ["Túi xách"],
      jewelry_styling: ["Phụ kiện"],
      belt_placement: ["Phụ kiện"],
      footwear_styling: ["Giày dép"],
    };
    if (
      roles[action.type] &&
      (!cats.length || !cats.some((c) => roles[action.type]!.includes(c)))
    )
      throw new Error(
        "Hành động styling không phù hợp danh mục món đồ liên quan.",
      );
    if (
      action.type === "sleeve_roll" &&
      action.itemIds.every((id) => {
        const c = candidates.find((c) => c.id === id)!;
        const sleeves = (c.profile?.sleeves ?? c.ai?.data.sleeves ?? "")
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .toLowerCase();
        return /khong tay|sat nach|sleeveless/.test(sleeves);
      })
    )
      throw new Error(
        "Không thể xắn tay áo khi hồ sơ xác nhận món không có tay.",
      );
    if (
      ["sleeve_roll", "cuff_roll", ...tuckTypes, "layering"].includes(
        action.type,
      ) &&
      !action.condition.trim()
    )
      throw new Error(
        "Hướng dẫn cần ghi điều kiện về độ dài, tay áo, chất liệu hoặc thời tiết trước khi áp dụng.",
      );
    const exclusive = (type: string) =>
      [...tuckTypes, "untucked"].includes(type)
        ? "tuck"
        : ["jacket_open", "jacket_closed"].includes(type)
          ? "jacket"
          : "";
    for (const other of r.stylingActions)
      if (
        other !== action &&
        exclusive(action.type) &&
        exclusive(action.type) === exclusive(other.type) &&
        action.itemIds.some((id) => other.itemIds.includes(id)) &&
        (!action.alternativeGroup ||
          action.alternativeGroup !== other.alternativeGroup)
      )
        throw new Error(
          "Các cách mặc thay thế nhau cần được đánh dấu là lựa chọn, không phải bước bắt buộc cùng lúc.",
        );
  }
  if (
    r.accessorySuggestions.some(
      (s) =>
        !candidates.some(
          (c) =>
            c.id === s.itemId && ["Túi xách", "Phụ kiện"].includes(c.category),
        ),
    )
  )
    throw new Error("AI đề xuất phụ kiện không thuộc tủ hoặc sai danh mục.");
  const core = candidates.filter(
    (c) =>
      originalIds.includes(c.id) &&
      ["Áo", "Quần", "Váy", "Đầm"].includes(c.category),
  );
  if (
    !core.some((c) => r.keptItemIds.includes(c.id)) ||
    core.filter((c) => r.removedItemIds.includes(c.id)).length > 1 ||
    r.removedItemIds.length > Math.max(1, Math.floor(originalIds.length / 2)) ||
    r.addedItemIds.length > 3
  )
    throw new Error(
      "AI đã thay đổi quá nhiều so với outfit gốc. Chưa áp dụng kết quả.",
    );
  const pairs = new Set<string>();
  for (const p of r.replacements) {
    if (
      !r.removedItemIds.includes(p.fromId) ||
      !r.addedItemIds.includes(p.toId) ||
      candidates.find((c) => c.id === p.fromId)?.category !==
        candidates.find((c) => c.id === p.toId)?.category ||
      pairs.has(p.fromId) ||
      pairs.has(p.toId)
    )
      throw new Error("AI mô tả món thay thế không hợp lệ.");
    pairs.add(p.fromId);
    pairs.add(p.toId);
  }
  if (
    (r.addedItemIds.length || r.removedItemIds.length) &&
    !r.changeReasons.some((s) => s.trim())
  )
    throw new Error("AI chưa giải thích lý do thay đổi outfit.");
  // Reuse completeness, category and anchor validation. Refinement score may decrease below 70.
  validateStylist(
    {
      outfits: [
        {
          title: "Kiểm tra outfit",
          description: "",
          itemIds: r.refinedItemIds,
          anchorItemId: prefs.keepAnchor ? (options.anchorId ?? null) : null,
          style: options.style,
          occasion: options.occasion,
          score: Math.max(70, r.score),
          colorHarmony: "",
          silhouetteBalance: "",
          styleConsistency: "",
          occasionSuitability: "",
          reasons: ["Kiểm tra"],
          stylingTips: [],
          missingItems: ["Kiểm tra giày dép"],
          warnings: [],
        },
      ],
      explanation: "",
    },
    candidates,
    {
      ...options,
      anchorId: prefs.keepAnchor ? options.anchorId : undefined,
      replacement: undefined,
    },
  );
  // Only presentation duplicates are repairable. Validate EVERY original row above
  // first, so a duplicate cannot hide an invented ID, invalid target or wrong category.
  // An explicit replacement is more informative than a generic optional suggestion.
  const replacementIds = new Set(
    r.alternativeSuggestions
      .filter((s) => s.replacesItemId !== null)
      .map((s) => s.itemId),
  );
  const optionalIds = new Set<string>();
  r.optionalAccessories = r.optionalAccessories.filter((s) => {
    if (replacementIds.has(s.itemId) || optionalIds.has(s.itemId)) return false;
    optionalIds.add(s.itemId);
    return true;
  });
  const alternativeKeys = new Set<string>();
  r.alternativeSuggestions = r.alternativeSuggestions.filter((s) => {
    if (
      s.replacesItemId === null &&
      (optionalIds.has(s.itemId) || replacementIds.has(s.itemId))
    )
      return false;
    // Different replacement targets are different choices, not duplicate rows.
    const key = JSON.stringify([s.itemId, s.replacesItemId]);
    if (alternativeKeys.has(key)) return false;
    alternativeKeys.add(key);
    return true;
  });
  return r;
}
export function parseJson(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    throw new Error(
      "AI trả JSON không hợp lệ. Hãy thử lại hoặc dùng Phối nhanh — Offline.",
    );
  }
}
export function parseAnalysis(value: unknown) {
  const result = analysisSchema.safeParse(parseJson(value));
  if (!result.success)
    throw new Error(
      "AI trả thông tin quần áo thiếu hoặc sai định dạng. Chưa áp dụng dữ liệu.",
    );
  return result.data;
}
export function validateStylist(
  value: unknown,
  candidates: Clothing[],
  options: StylistOptions,
): StylistResponse {
  const result = stylistSchema.safeParse(parseJson(value));
  if (!result.success)
    throw new Error(
      "AI trả bản phối thiếu trường hoặc sai định dạng. Chưa lưu outfit.",
    );
  const seen = new Set<string>();

  for (const look of result.data.outfits) {
    if (look.score < 70)
      throw new Error(
        "AI chưa đánh giá bản phối đạt ngưỡng chất lượng. Hãy phối lại hoặc dùng Offline.",
      );
    if (new Set(look.itemIds).size !== look.itemIds.length)
      throw new Error("AI đã lặp món đồ trong outfit.");
    const selected = look.itemIds.map((id) =>
      candidates.find((c) => c.id === id),
    );
    if (selected.some((c) => !c))
      throw new Error("AI trả ID không tồn tại trong danh sách ứng viên.");
    if (look.anchorItemId && !look.itemIds.includes(look.anchorItemId))
      throw new Error("Món chủ đạo AI không có trong outfit.");
    if (
      options.anchorId &&
      (!look.itemIds.includes(options.anchorId) ||
        look.anchorItemId !== options.anchorId)
    )
      throw new Error("AI đã bỏ mất món đồ chủ đạo của bạn.");
    const count = (cat: string) =>
      selected.filter((c) => c!.category === cat).length;
    if (
      count("Đầm")
        ? count("Đầm") !== 1 || count("Áo") + count("Quần") + count("Váy") > 0
        : count("Áo") !== 1 || count("Quần") + count("Váy") !== 1
    )
      throw new Error(
        "AI trả outfit thiếu hoặc xung đột thành phần trang phục chính.",
      );
    if (
      ["Giày dép", "Áo khoác", "Túi xách", "Phụ kiện"].some(
        (cat) => count(cat) > 1,
      )
    )
      throw new Error("AI trả quá nhiều món cùng loại trong outfit.");
    if (!count("Giày dép") && !look.missingItems.length)
      throw new Error("AI cần ghi rõ giày dép còn thiếu.");
    const swap = options.replacement;
    if (swap) {
      const retained = swap.outfit.clothingIds.filter(
        (id) => id !== swap.itemId,
      );
      const old = candidates.find((c) => c.id === swap.itemId);
      const added = look.itemIds.filter((id) => !retained.includes(id));
      if (
        look.itemIds.includes(swap.itemId) ||
        retained.some((id) => !look.itemIds.includes(id)) ||
        added.length !== 1 ||
        candidates.find((c) => c.id === added[0])?.category !== old?.category
      )
        throw new Error(
          "AI đổi món không giữ đúng các món còn lại hoặc danh mục thay thế.",
        );
    }
    const key = [...look.itemIds].sort().join("|");
    if (seen.has(key)) throw new Error("AI trả các outfit trùng nhau.");
    seen.add(key);
  }
  if (!result.data.outfits.length && !result.data.explanation.trim())
    throw new Error("AI cần giải thích vì sao chưa đủ đồ để phối.");
  return result.data;
}

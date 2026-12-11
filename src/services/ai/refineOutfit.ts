import type { Clothing, Outfit } from "../../types";
import { db } from "../database";
import { toPlainData } from "../cloneable";
import { compactProfile, bytes } from "./context";
import { ensureProfiles, hashText } from "./profiles";
import { thumbnail } from "./images";
import { personalization } from "./outfitStylist";
import { refinementPrompt } from "./prompts";
import { normalizeRefinement } from "./refinementGoals";
import { colorHarmony } from "../recommendation";
import { validateRefinement, requestContextSchema } from "./validation";
import { AiError } from "./errors";
import type {
  AiModel,
  AiProvider,
  RefinementResponse,
  SmartClothingProfile,
  StylistOptions,
  RefinementPreferences,
} from "./types";

export const REFINEMENT_PROMPT_VERSION = "outfit-refinement-v2.1";
// The preview and request share exactly this selection: anchor, core, then supporting pieces.
export function refinementImages(outfit: Outfit, clothes: Clothing[]) {
  const order = [
    "Đầm",
    "Áo",
    "Quần",
    "Váy",
    "Áo khoác",
    "Giày dép",
    "Túi xách",
    "Phụ kiện",
  ];
  return clothes
    .filter((c) => outfit.clothingIds.includes(c.id))
    .sort(
      (a, b) =>
        Number(b.id === outfit.ai?.requestContext?.anchorId) -
          Number(a.id === outfit.ai?.requestContext?.anchorId) ||
        order.indexOf(a.category) - order.indexOf(b.category) ||
        a.id.localeCompare(b.id),
    )
    .slice(0, 6);
}
export async function refineOutfit(
  original: Outfit,
  provider: AiProvider,
  model: AiModel,
  config: {
    consentedImageIds: string[];
    preferences?: Partial<RefinementPreferences>;
    signal?: AbortSignal;
    bypassCache?: boolean;
    onProgress?: (message: string) => void;
  },
) {
  const preferences = normalizeRefinement(config.preferences);
  const outfit = toPlainData(original),
    signal = config.signal;
  const check = () => {
    if (signal?.aborted)
      throw new AiError(
        "cancel",
        "Đã hủy phân tích nâng cao. Bản gốc vẫn được giữ.",
      );
  };
  check();
  if (!outfit.ai?.requestContext)
    throw new Error(
      "Outfit cũ chưa có snapshot yêu cầu. Hãy phối từ hồ sơ để dùng phân tích nâng cao.",
    );
  const context = requestContextSchema.parse(outfit.ai.requestContext);
  const anchorId = outfit.clothingIds.includes(context.anchorId ?? "")
    ? context.anchorId
    : (outfit.ai.anchorItemId ?? undefined);
  const options: StylistOptions = {
    ...context,
    anchorId: preferences.keepAnchor ? anchorId : undefined,
    mode: "text",
  };
  config.onProgress?.("Đọc outfit và chuẩn bị hồ sơ…");
  const clothes = await db.clothes.toArray();
  if (outfit.clothingIds.some((id) => !clothes.some((c) => c.id === id)))
    throw new Error("Outfit có món đã bị xóa. Bản gốc vẫn được giữ.");
  const selected = refinementImages(outfit, clothes),
    imageIds = selected.map((c) => c.id);
  if (
    !imageIds.length ||
    imageIds.length !== config.consentedImageIds.length ||
    imageIds.some((id) => !config.consentedImageIds.includes(id))
  )
    throw new Error(
      "Danh sách ảnh đã thay đổi. Hãy kiểm tra và xác nhận lại trước khi gửi.",
    );
  const profiles = await ensureProfiles(clothes, signal),
    feedback = await personalization();
  check();
  const fingerprintFor = async (
    rows: Clothing[],
    prepared?: SmartClothingProfile[],
  ) =>
    hashText(
      JSON.stringify({
        profiles: prepared ?? (await ensureProfiles(rows, signal)),
        edits: rows.map((c) => [c.id, c.updatedAt, c.favorite, c.wearCount]),
      }),
    );
  const fingerprint = await fingerprintFor(clothes, profiles);
  const key =
    "refine:" +
    (await hashText(
      JSON.stringify({
        outfit: {
          itemIds: outfit.clothingIds,
          title: outfit.name,
          description: outfit.ai.description,
          reasons: outfit.reasons,
          tips: outfit.tips,
          score: outfit.score,
        },
        context,
        preferences,
        responseSchemaVersion: 2,
        fingerprint,
        imageIds,
        model,
        prompt: REFINEMENT_PROMPT_VERSION,
        feedback,
      }),
    ));
  // Separate namespace and typed payload; existing cache store requires no DB migration.
  const cached = config.bypassCache
    ? undefined
    : await db.recommendationCache.get(key);
  const required = profiles.filter((p) => outfit.clothingIds.includes(p.id));
  const anchor = profiles.find((p) => p.id === anchorId) ?? required[0];
  // Search the whole owned wardrobe, not the old 8k pool, before ranking accessories.
  const accessories = profiles.filter(
    (p) =>
      !outfit.clothingIds.includes(p.id) &&
      ["Túi xách", "Phụ kiện"].includes(p.category),
  );
  const rank = (p: SmartClothingProfile) =>
    (p.styles.includes(context.style) ? 4 : 0) +
    (p.occasions.includes(context.occasion) ? 4 : 0) +
    (p.seasons.includes(context.season) || p.seasons.includes("Quanh năm")
      ? 2
      : 0) +
    (anchor ? colorHarmony(anchor.color, p.color).score / 10 : 0);
  accessories.sort((a, b) => rank(b) - rank(a) || a.id.localeCompare(b.id));
  const other = profiles
    .filter(
      (p) =>
        !outfit.clothingIds.includes(p.id) &&
        !["Túi xách", "Phụ kiện"].includes(p.category),
    )
    .sort((a, b) => rank(b) - rank(a) || a.id.localeCompare(b.id));
  const picked: typeof profiles = [];
  for (let round = 0; round < 3; round++)
    for (const category of [...new Set(other.map((p) => p.category))]) {
      const p = other.filter((p) => p.category === category)[round];
      if (p) picked.push(p);
    }
  const input = {
    outfitId: outfit.id,
    originalItemIds: outfit.clothingIds,
    context,
    anchorId: anchorId ?? null,
    refinement: preferences,
    original: {
      title: outfit.name,
      description: outfit.ai.description,
      reasons: outfit.reasons,
      stylingTips: outfit.tips,
      score: outfit.score,
    },
    feedback,
    wardrobe: required.map((p) => compactProfile(p, p.id)),
    alternatives: [...accessories, ...picked].map((p) =>
      compactProfile(p, p.id),
    ),
    accessoryCoverage: {
      owned: accessories.length,
      included: accessories.length,
      complete: true,
    },
    verifiedImageIds: imageIds,
  };
  const promptFor = () => refinementPrompt(input);
  let prompt = promptFor();
  while (bytes(prompt) > 48000 && input.alternatives.length) {
    input.alternatives.pop();
    input.accessoryCoverage.included = input.alternatives.filter((p) =>
      ["Túi xách", "Phụ kiện"].includes(String(p.category)),
    ).length;
    input.accessoryCoverage.complete =
      input.accessoryCoverage.included === accessories.length;
    prompt = promptFor();
  }
  if (bytes(prompt) > 48000)
    throw new Error(
      "Hồ sơ outfit vượt ngân sách nâng cao. Hãy rút gọn metadata trước khi thử lại.",
    );
  const candidateIds = new Set(
    [...input.wardrobe, ...input.alternatives].map((p) => p.id),
  );
  const candidates = clothes.filter((c) => candidateIds.has(c.id));
  let response: RefinementResponse | undefined;
  if (cached?.refinement) {
    try {
      response = validateRefinement(
        cached.refinement,
        outfit.clothingIds,
        candidates,
        options,
        imageIds,
        preferences,
        clothes,
      );
    } catch {
      /* stale/invalid cache is ignored */
    }
  }
  const cacheHit = !!response;
  if (!response) {
    config.onProgress?.(`Thu nhỏ ${selected.length} ảnh đã xác nhận…`);
    const images = [];
    for (const c of selected) {
      check();
      images.push(
        await thumbnail(c.processedImage ?? c.image, c.id, 320, c.aiCrop),
      );
    }
    check();
    config.onProgress?.("Gemini đang phân tích hình ảnh outfit đã chọn…");
    const raw = await provider.generate(
      { task: "refinement", model, prompt, images },
      signal,
    );
    check();
    config.onProgress?.("Kiểm tra ID, món chủ đạo và các thay đổi…");
    response = validateRefinement(
      raw,
      outfit.clothingIds,
      candidates,
      options,
      imageIds,
      preferences,
      clothes,
    );
  }
  if (
    !input.accessoryCoverage.complete &&
    response.unavailableAccessories?.length
  )
    throw new Error(
      "Chưa xét đủ phụ kiện trong context; AI không được khẳng định món chưa có trong tủ.",
    );
  check();
  if ((await fingerprintFor(await db.clothes.toArray())) !== fingerprint)
    throw new Error(
      "Tủ đồ đã thay đổi trong lúc phân tích. Bản gốc vẫn được giữ; hãy kiểm tra lại ảnh.",
    );
  if (JSON.stringify(await personalization()) !== JSON.stringify(feedback))
    throw new Error(
      "Phản hồi hoặc sở thích đã thay đổi. Hãy phân tích lại để dùng context mới.",
    );
  check();
  const r = response,
    now = new Date().toISOString();
  const variantId =
    "refined-" +
    (await hashText(JSON.stringify({ key, response: r }))).slice(0, 48);
  const missing = r.refinedItemIds.some(
    (id) => clothes.find((c) => c.id === id)?.category === "Giày dép",
  )
    ? []
    : ["Giày dép phù hợp"];
  const refined: Outfit = {
    ...outfit,
    id: variantId,
    name: (outfit.name + " · Nâng cao").slice(0, 120),
    clothingIds: r.refinedItemIds,
    score: r.score,
    missing,
    reasons: r.changeReasons.length ? r.changeReasons : outfit.reasons,
    tips:
      (r.stylingActions ?? []).map((a) => a.instruction).join("\n") ||
      r.stylingTips.join("\n"),
    wearCount: 0,
    createdAt: now,
    updatedAt: now,
    ai: {
      ...outfit.ai,
      itemIds: r.refinedItemIds,
      anchorItemId:
        anchorId && r.refinedItemIds.includes(anchorId) ? anchorId : null,
      refinementOptions: preferences,
      description: r.summary ?? outfit.ai.description,
      missingItems: missing,
      reasons: r.changeReasons.length ? r.changeReasons : outfit.ai.reasons,
      stylingTips: r.stylingTips,
      score: r.score,
      warnings: r.warnings,
      colorHarmony: r.visualAssessment.colorHarmony,
      silhouetteBalance: r.visualAssessment.silhouetteBalance,
      occasionSuitability: r.visualAssessment.occasionSuitability,
      verification: "verified",
      model,
      requestContext: context,
      refinement: r,
      originalOutfitId: outfit.id,
      promptVersion: REFINEMENT_PROMPT_VERSION,
    },
  };
  if (!cacheHit)
    await db.transaction("rw", db.recommendationCache, async () => {
      check();
      await db.recommendationCache.put(
        toPlainData({
          key,
          fingerprint,
          refinement: r,
          response: { outfits: [], explanation: "" },
          createdAt: now,
          verification: "verified",
          warning: "",
          verifiedIds: [r.verifiedImageIds],
          suggestions: {},
        }),
      );
      check();
    });
  check();
  return { outfit: refined, cacheHit, imageIds };
}

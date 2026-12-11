import { db } from "../database";
import { toPlainData } from "../cloneable";
import type { Clothing, Outfit } from "../../types";
import { ensureProfiles, hashText } from "./profiles";
import { buildWardrobeContext, decodeResponse } from "./context";
import { validateStylist, requestContextSchema } from "./validation";
import { reconcileMissing } from "./missingItems";
import { diverse } from "../outfitDiversity";
import { AiError } from "./errors";
import {
  PROMPT_VERSION,
  type AiProvider,
  type AiModel,
  type StylistOptions,
  type OutfitFeedback,
  type StylistDiagnostics,
  type StylistResponse,
  type RecommendationCache,
} from "./types";
// Explicit selection helper remains available; default has no fixed 24-item cap.
export function selectCandidates(
  clothes: Clothing[],
  _options: StylistOptions,
  limit = Infinity,
) {
  return [...clothes].sort((a, b) => a.id.localeCompare(b.id)).slice(0, limit);
}
export async function personalization() {
  const feedback = await db.feedback
    .orderBy("createdAt")
    .reverse()
    .limit(12)
    .toArray();
  const saved = await db.outfits
    .orderBy("createdAt")
    .reverse()
    .limit(8)
    .toArray();
  const history = await db.wearHistory
    .orderBy("wornAt")
    .reverse()
    .limit(8)
    .toArray();
  const preferences = await db.settings.bulkGet([
    "preferredStyles",
    "preferredColors",
  ]);
  return {
    feedback: feedback.map((f) => ({
      rating: f.rating,
      reason: f.reason.slice(0, 200),
      itemIds: f.itemIds,
      style: f.style,
      colors: f.colors,
    })),
    saved: saved.map((o) => ({ name: o.name, itemIds: o.clothingIds })),
    history: history.map((h) => ({ itemIds: h.clothingIds, wornAt: h.wornAt })),
    preferences: preferences.filter(Boolean),
  };
}

export async function styleOutfits(
  _clothes: Clothing[],
  options: StylistOptions,
  provider: AiProvider,
  model: AiModel,
  signal?: AbortSignal,
  onProgress?: (message: string) => void,
  onDiagnostics?: (d: StylistDiagnostics) => void,
) {
  options = toPlainData(options);
  const requestContext = requestContextSchema.parse(options);
  const start = performance.now(),
    d: StylistDiagnostics = {
      readMs: 0,
      profilesMs: 0,
      resizeMs: 0,
      serializeMs: 0,
      apiMs: 0,
      parseMs: 0,
      validateMs: 0,
      totalMs: 0,
      payloadBytes: 0,
      estimatedTokens: 0,
      available: 0,
      included: 0,
      ready: 0,
      images: 0,
      cacheHit: false,
      verification: "text",
    };
  const check = () => {
    if (signal?.aborted) throw new AiError("cancel", "Đã hủy yêu cầu AI.");
  };
  const timing = (t: {
    serializeMs: number;
    apiMs: number;
    parseMs: number;
    payloadBytes: number;
  }) => {
    d.serializeMs += t.serializeMs;
    d.apiMs += t.apiMs;
    d.parseMs += t.parseMs;
    d.payloadBytes += t.payloadBytes;
  };
  try {
    onProgress?.("Đọc toàn bộ tủ đồ từ IndexedDB…");
    let at = performance.now();
    const [clothes, context] = await Promise.all([
      db.clothes.toArray(),
      personalization(),
    ]);
    d.readMs = performance.now() - at;
    check();
    d.available = clothes.length;
    if (!clothes.length) throw new Error("Tủ đồ chưa có món để phối.");
    onProgress?.("Chuẩn bị hồ sơ và kiểm tra ngân sách context…");
    at = performance.now();
    if (
      options.replacement?.outfit.clothingIds.some(
        (id) => !clothes.some((c) => c.id === id),
      )
    )
      throw new Error(
        "Tủ đồ đã thay đổi; outfit cũ có món không còn sở hữu. Hãy phối lại trước khi đổi món.",
      );
    const profiles = await ensureProfiles(clothes, signal);
    d.ready = profiles.filter((p) => p.status === "ready").length;
    const wardrobe = buildWardrobeContext(
      clothes,
      profiles,
      options,
      context,
      model,
    );
    d.profilesMs = performance.now() - at;
    d.included = wardrobe.selected.length;
    d.estimatedTokens = wardrobe.estimatedTokens;
    if (
      options.anchorId &&
      !wardrobe.selected.some((c) => c.id === options.anchorId)
    )
      throw new Error("Món chủ đạo không còn trong tủ.");
    const fingerprint = await hashText(
      JSON.stringify({
        profiles,
        edits: clothes.map((c) => [c.id, c.updatedAt, c.favorite, c.wearCount]),
      }),
    );
    const key = await hashText(
      JSON.stringify({
        fingerprint,
        context,
        model,
        prompt: PROMPT_VERSION,
        mode: "text",
        anchor: options.anchorId,
        request: options.request,
        style: options.style,
        occasion: options.occasion,
        season: options.season,
        weather: options.weather,
        creativity: options.creativity ?? "Thời trang",
        budget: options.contextBudgetTokens ?? 24000,
        replacement: options.replacement
          ? {
              ids: options.replacement.outfit.clothingIds,
              itemId: options.replacement.itemId,
            }
          : null,
      }),
    );
    let cached = options.bypassCache
      ? undefined
      : await db.recommendationCache.get(key);
    check();
    let response: StylistResponse,
      warning = "",
      suggestions: RecommendationCache["suggestions"] = {};
    if (cached) {
      try {
        response = validateStylist(cached.response, wardrobe.selected, options);
        warning = cached.warning;
        d.cacheHit = true;
      } catch {
        await db.recommendationCache.delete(key);
        cached = undefined;
      }
    }
    if (!cached) {
      onProgress?.(
        `Gửi hồ sơ ${wardrobe.selected.length}/${clothes.length} món · không gửi ảnh…`,
      );
      const raw = await provider.generate(
        { task: "stylist", model, prompt: wardrobe.prompt, images: [] },
        signal,
        timing,
      );
      check();
      at = performance.now();
      const decoded = decodeResponse(raw, wardrobe.reverse, wardrobe.selected);
      d.parseMs += performance.now() - at;
      at = performance.now();
      response = validateStylist(decoded, wardrobe.selected, options);
      d.validateMs += performance.now() - at;
      response.outfits = diverse(
        response.outfits,
        (o) => clothes.filter((c) => o.itemIds.includes(c.id)),
        options,
      );
    }
    check();
    // A full DB re-read checks ownership, image/profile edits and missing suggestions after network wait.
    const latest = await db.clothes.toArray();
    const original = JSON.stringify(
      clothes.map((c) => [
        c.id,
        c.updatedAt,
        c.ai,
        c.profile?.imageHash,
        c.aiCrop,
      ]),
    );
    if (
      JSON.stringify(
        latest.map((c) => [
          c.id,
          c.updatedAt,
          c.ai,
          c.profile?.imageHash,
          c.aiCrop,
        ]),
      ) !== original
    ) {
      // ensureProfiles may have populated derived hashes without changing clothing metadata.
      const stable = (list: Clothing[]) =>
        JSON.stringify(list.map((c) => [c.id, c.updatedAt, c.ai, c.aiCrop]));
      if (stable(latest) !== stable(clothes))
        throw new Error("Tủ đồ đã thay đổi trong lúc AI xử lý. Hãy phối lại.");
    }
    response = response!;
    const cacheResponse = toPlainData(response);
    suggestions = reconcileMissing(response, latest, wardrobe.complete);
    if (!cached) {
      check();
      await db.recommendationCache.put(
        toPlainData({
          key,
          fingerprint,
          response: cacheResponse,
          createdAt: new Date().toISOString(),
          verification: d.verification,
          warning,
          verifiedIds: [],
          suggestions,
        }),
      );
    }

    const outfits = response.outfits.map((look) => {
      const now = new Date().toISOString();
      return {
        id: crypto.randomUUID(),
        name: look.title,
        clothingIds: look.itemIds,
        score: look.score,
        reasons: look.reasons,
        tips: look.stylingTips.join("\n"),
        missing: look.missingItems,
        notes: "",
        wearCount: 0,
        createdAt: now,
        updatedAt: now,
        ai: {
          ...look,
          requestContext,
          model,
          promptVersion: PROMPT_VERSION,
          verification: "text" as const,
          ownedSuggestions:
            suggestions[[...look.itemIds].sort().join("|")] ?? [],
        },
      } satisfies Outfit;
    });
    d.totalMs = performance.now() - start;
    onDiagnostics?.({ ...d });
    return {
      outfits,
      explanation: response.explanation,
      warning,
      diagnostics: d,
    };
  } catch (e) {
    d.totalMs = performance.now() - start;
    onDiagnostics?.({ ...d });
    throw e;
  }
}
export async function saveFeedback(
  outfit: Outfit,
  rating: OutfitFeedback["rating"],
  reason: string,
  clothes: Clothing[],
) {
  const feedback: OutfitFeedback = {
    id: outfit.id,
    outfitId: outfit.id,
    rating,
    reason: reason.slice(0, 500),
    itemIds: [...outfit.clothingIds],
    style: outfit.ai?.style ?? "",
    colors: clothes
      .filter((c) => outfit.clothingIds.includes(c.id))
      .map((c) => c.color),
    createdAt: new Date().toISOString(),
  };
  await db.feedback.put(toPlainData(feedback));
  return feedback;
}

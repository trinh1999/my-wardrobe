import { db } from "../database";
import { toPlainData } from "../cloneable";
import { imageHash } from "./images";
import {
  PROFILE_VERSION,
  ANALYSIS_PROMPT_VERSION,
  type AnalysisMetadata,
  type SmartClothingProfile,
} from "./types";
import type { Clothing } from "../../types";
export const coreFields = [
  "name",
  "category",
  "subcategory",
  "color",
  "secondaryColor",
  "pattern",
  "material",
  "formality",
  "styles",
  "seasons",
  "occasions",
] as const;
const visualFields = [
  "palette",
  "undertone",
  "texture",
  "silhouette",
  "fit",
  "length",
  "neckline",
  "sleeves",
  "layeringRole",
  "visualWeight",
  "highlights",
  "pairing",
  "avoid",
] as const;
export const normalizedCrop = (crop: Clothing["aiCrop"]) => ({
  x: crop?.x ?? 0,
  y: crop?.y ?? 0,
  width: crop?.width ?? 100,
  height: crop?.height ?? 100,
});
export async function hashText(text: string) {
  return imageHash(new Blob([text]));
}
export function cropHash(crop: Clothing["aiCrop"]) {
  return hashText(JSON.stringify(normalizedCrop(crop)));
}
export async function buildProfile(c: Clothing): Promise<SmartClothingProfile> {
  const [hash, chash] = await Promise.all([
    imageHash(c.processedImage ?? c.image),
    cropHash(c.aiCrop),
  ]);
  const ai = c.ai,
    sameImage =
      !!ai && ai.imageHash === hash && (await cropHash(ai.crop)) === chash;
  const data = sameImage ? ai!.data : undefined;
  const stale =
    !!ai &&
    (!sameImage ||
      ai.profileVersion !== PROFILE_VERSION ||
      ai.promptVersion !== ANALYSIS_PROMPT_VERSION);
  const manualFields = [
    ...new Set(c.profile?.manualFields ?? (c.ai ? [] : coreFields)),
  ];
  const visual = (key: (typeof visualFields)[number]) =>
    manualFields.includes(key) && c.profile ? c.profile[key] : data?.[key];
  const result: SmartClothingProfile = {
    id: c.id,
    name: c.name,
    category: c.category,
    subcategory: c.subcategory,
    color: c.color,
    secondaryColor: c.secondaryColor,
    palette: (visual("palette") as string[] | undefined) ?? [
      c.color,
      ...(c.secondaryColor ? [c.secondaryColor] : []),
    ],
    undertone: String(visual("undertone") ?? "Chưa rõ"),
    pattern: c.pattern,
    material: c.material,
    materialUncertain: data?.materialUncertain ?? true,
    texture: String(visual("texture") ?? "Chưa rõ"),
    silhouette: String(visual("silhouette") ?? data?.cut ?? "Chưa rõ"),
    fit: String(visual("fit") ?? "Chưa rõ"),
    length: String(visual("length") ?? "Chưa rõ"),
    neckline: String(visual("neckline") ?? "Chưa rõ"),
    sleeves: String(visual("sleeves") ?? "Chưa rõ"),
    formality: c.formality,
    styles: [...c.styles],
    seasons: [...c.seasons],
    occasions: [...c.occasions],
    layeringRole: String(visual("layeringRole") ?? "Chưa rõ"),
    visualWeight: String(visual("visualWeight") ?? "Chưa rõ"),
    highlights: (visual("highlights") as string[] | undefined) ?? [],
    pairing: (visual("pairing") as string[] | undefined) ?? [],
    avoid: (visual("avoid") as string[] | undefined) ?? [],
    confidence: data?.confidence ?? null,
    source: data ? "AI" : "manual",
    status: stale ? "stale" : data ? "ready" : "manual",
    imageHash: hash,
    cropHash: chash,
    profileVersion: PROFILE_VERSION,
    modelVersion: ai?.model ?? "",
    analyzedAt: ai?.analyzedAt ?? null,
    manualFields,
  };
  return result;
}
export async function profileForEdit(c: Clothing, previous?: Clothing) {
  const fields = new Set(c.profile?.manualFields ?? []);
  if (previous) {
    for (const field of coreFields)
      if (JSON.stringify(c[field]) !== JSON.stringify(previous[field]))
        fields.add(field);
    for (const field of visualFields) {
      if (
        c.ai &&
        previous.ai &&
        JSON.stringify(c.ai.data[field]) !==
          JSON.stringify(previous.ai.data[field])
      )
        fields.add(field);
    }
  }
  // Visual edits in the form are explicit confirmations. Copy only those values before rebuilding.
  if (c.profile) {
    if (c.ai && previous?.ai && c.ai.data.cut !== previous.ai.data.cut) {
      fields.add("silhouette");
      c.profile.silhouette = c.ai.data.cut;
    }
    for (const field of visualFields)
      if (fields.has(field) && c.ai?.data[field] !== undefined)
        (c.profile as unknown as Record<string, unknown>)[field] =
          c.ai.data[field];
    c.profile.manualFields = [...fields];
  }
  c.profile = await buildProfile(c);
  c.profile.manualFields = [...fields];
  return c;
}
export async function ensureProfiles(
  clothes: Clothing[],
  signal?: AbortSignal,
) {
  const profiles: SmartClothingProfile[] = [];
  for (const c of clothes) {
    if (signal?.aborted) throw new Error("Đã hủy chuẩn bị hồ sơ.");
    const profile = await buildProfile(c);
    profiles.push(profile);
    if (JSON.stringify(profile) !== JSON.stringify(c.profile))
      await db.transaction("rw", db.clothes, async () => {
        const current = await db.clothes.get(c.id);
        if (
          current &&
          current.updatedAt === c.updatedAt &&
          JSON.stringify(current.aiCrop) === JSON.stringify(c.aiCrop) &&
          current.image.size === c.image.size &&
          current.image.type === c.image.type &&
          JSON.stringify(current.ai) === JSON.stringify(c.ai) &&
          JSON.stringify(current.profile) === JSON.stringify(c.profile)
        )
          await db.clothes.update(c.id, toPlainData({ profile }));
      });
  }
  return profiles;
}
// A queued analysis enriches the visual profile; existing confirmed clothing fields are never replaced.
export async function clothingWithAnalysis(
  c: Clothing,
  analysis: AnalysisMetadata,
) {
  const updated = toPlainData(c);
  await applyAnalysisToDraft(updated, analysis, true);
  return updated;
}
export async function applyAnalysisToDraft(
  c: Clothing,
  analysis: AnalysisMetadata,
  preserveCore = !!c.profile,
) {
  if (!preserveCore) {
    for (const field of coreFields)
      (c as unknown as Record<string, unknown>)[field] = toPlainData(
        analysis.data[field],
      );
    c.material =
      analysis.data.material +
      (analysis.data.materialUncertain ? " (ước tính từ ảnh)" : "");
  }
  c.ai = toPlainData(analysis);
  for (const field of visualFields)
    if (c.profile?.manualFields.includes(field))
      (c.ai.data as unknown as Record<string, unknown>)[field] = toPlainData(
        c.profile[field],
      );
  if (c.profile?.manualFields.includes("silhouette"))
    c.ai.data.cut = c.profile.silhouette;
  c.profile = await buildProfile(c);
}

import { db } from "../database";
import { toPlainData } from "../cloneable";
import { cropHash } from "./profiles";
import { imageHash, thumbnail } from "./images";
import { analysisPrompt } from "./prompts";
import { parseAnalysis } from "./validation";
import {
  ANALYSIS_PROMPT_VERSION,
  PROFILE_VERSION,
  type AiProvider,
  type ImageCrop,
  type AiModel,
  type AnalysisMetadata,
} from "./types";
export async function analyzeClothing(
  image: Blob,
  provider: AiProvider,
  model: AiModel,
  signal?: AbortSignal,
  force = false,
  crop?: ImageCrop,
): Promise<AnalysisMetadata> {
  const hash = await imageHash(image),
    key = `${hash}:${await cropHash(crop)}:${model}:${ANALYSIS_PROMPT_VERSION}:${PROFILE_VERSION}`;
  if (signal?.aborted) throw new Error("Đã hủy phân tích ảnh.");
  if (!force) {
    const cached = await db.aiAnalysis.get(key);
    if (cached) return { ...cached, data: parseAnalysis(cached.data) };
  }
  const input = await thumbnail(image, "selected-clothing", 640, crop);
  if (signal?.aborted) throw new Error("Đã hủy phân tích ảnh.");
  const data = parseAnalysis(
    await provider.generate(
      { task: "analysis", model, prompt: analysisPrompt(), images: [input] },
      signal,
    ),
  );
  if (signal?.aborted) throw new Error("Đã hủy phân tích ảnh.");
  const result = {
    data,
    crop,
    imageHash: hash,
    model,
    promptVersion: ANALYSIS_PROMPT_VERSION,
    profileVersion: PROFILE_VERSION,
    cropHash: await cropHash(crop),
    analyzedAt: new Date().toISOString(),
  };
  await db.aiAnalysis.put(toPlainData({ key, ...result }));
  return result;
}

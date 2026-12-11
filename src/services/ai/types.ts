import type { Clothing, Outfit, RecommendationOptions } from "../../types";
export const AI_MODELS = ["gemini-3.5-flash-lite", "gemini-3.8-flash"] as const;
export type AiModel = (typeof AI_MODELS)[number];
export const PROMPT_VERSION = "wardrobe-stylist-v3";
export const PROFILE_VERSION = 1;
export const ANALYSIS_PROMPT_VERSION = "clothing-profile-v2";
export interface AiImage {
  id: string;
  mimeType: "image/jpeg";
  data: string;
}
export interface AiRequest {
  task: "analysis" | "stylist" | "verification" | "refinement";
  model: AiModel;
  prompt: string;
  images: AiImage[];
}
export interface AiProvider {
  readonly identity: string;
  generate(
    request: AiRequest,
    signal?: AbortSignal,
    onTiming?: (timing: ProviderTiming) => void,
  ): Promise<unknown>;
}
export interface ClothingAnalysis {
  palette?: string[];
  undertone?: string;
  texture?: string;
  silhouette?: string;
  layeringRole?: string;
  visualWeight?: string;
  pairing?: string[];
  avoid?: string[];
  name: string;
  category: Clothing["category"];
  subcategory: string;
  color: string;
  secondaryColor: string;
  pattern: string;
  material: string;
  materialUncertain: boolean;
  cut: string;
  fit: string;
  length: string;
  neckline: string;
  sleeves: string;
  styles: string[];
  formality: number;
  seasons: string[];
  occasions: string[];
  highlights: string[];
  description: string;
  confidence: number;
}
export interface ImageCrop {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface AnalysisMetadata {
  profileVersion?: number;
  cropHash?: string;
  crop?: ImageCrop;
  data: ClothingAnalysis;
  imageHash: string;
  model: string;
  promptVersion: string;
  analyzedAt: string;
}
export interface AnalysisCache extends AnalysisMetadata {
  key: string;
}
export interface StylistLook {
  title: string;
  description: string;
  itemIds: string[];
  anchorItemId: string | null;
  style: string;
  occasion: string;
  score: number;
  colorHarmony: string;
  silhouetteBalance: string;
  styleConsistency: string;
  occasionSuitability: string;
  reasons: string[];
  stylingTips: string[];
  missingItems: string[];
  warnings: string[];
}
export interface StylistResponse {
  outfits: StylistLook[];
  explanation: string;
}
export interface AiOutfitMetadata extends StylistLook {
  refinementOptions?: RefinementPreferences;
  requestContext?: StylistRequestContext;
  refinement?: RefinementResponse;
  originalOutfitId?: string;
  verification?: "text" | "verified" | "unverified";
  ownedSuggestions?: { requested: string; itemIds: string[] }[];
  model: string;
  promptVersion: string;
}
export interface OutfitFeedback {
  id: string;
  outfitId: string;
  rating: "like" | "dislike";
  reason: string;
  itemIds: string[];
  style: string;
  colors: string[];
  createdAt: string;
}
export interface StylistOptions extends RecommendationOptions {
  mode?: "text";
  creativity?: "An toàn" | "Thời trang" | "Cá tính";
  contextBudgetTokens?: number;
  bypassCache?: boolean;
  weather: string;
  request: string;
  replacement?: { outfit: Outfit; itemId: string };
  previousIds?: string[][];
}

export interface SmartClothingProfile {
  id: string;
  name: string;
  category: Clothing["category"];
  subcategory: string;
  color: string;
  secondaryColor: string;
  palette: string[];
  undertone: string;
  pattern: string;
  material: string;
  materialUncertain: boolean;
  texture: string;
  silhouette: string;
  fit: string;
  length: string;
  neckline: string;
  sleeves: string;
  formality: number;
  styles: string[];
  seasons: string[];
  occasions: string[];
  layeringRole: string;
  visualWeight: string;
  highlights: string[];
  pairing: string[];
  avoid: string[];
  confidence: number | null;
  source: "manual" | "AI";
  status: "manual" | "ready" | "stale";
  imageHash: string;
  cropHash: string;
  profileVersion: number;
  modelVersion: string;
  analyzedAt: string | null;
  manualFields: string[];
}
export interface ProviderTiming {
  serializeMs: number;
  apiMs: number;
  parseMs: number;
  payloadBytes: number;
}
export interface StylistDiagnostics extends ProviderTiming {
  readMs: number;
  profilesMs: number;
  resizeMs: number;
  validateMs: number;
  totalMs: number;
  estimatedTokens: number;
  available: number;
  included: number;
  ready: number;
  images: number;
  cacheHit: boolean;
  verification: "text" | "verified" | "partial" | "unverified";
}
export interface RecommendationCache {
  refinement?: RefinementResponse;
  key: string;
  fingerprint: string;
  response: StylistResponse;
  createdAt: string;
  verification: StylistDiagnostics["verification"];
  warning: string;
  verifiedIds: string[][];
  suggestions: Record<string, { requested: string; itemIds: string[] }[]>;
}
export type StylistRequestContext = Pick<
  StylistOptions,
  | "anchorId"
  | "request"
  | "style"
  | "occasion"
  | "season"
  | "weather"
  | "creativity"
>;
export interface RefinementResponse {
  responseSchemaVersion?: number;
  refinementGoal?: RefinementGoal;
  summary?: string;
  stylingActions?: StylingAction[];
  optionalAccessories?: { itemId: string; reason: string }[];
  alternativeSuggestions?: {
    itemId: string;
    replacesItemId: string | null;
    reason: string;
  }[];
  visualFocus?: string[];
  unavailableAccessories?: string[];
  originalItemIds: string[];
  refinedItemIds: string[];
  keptItemIds: string[];
  addedItemIds: string[];
  removedItemIds: string[];
  replacements: { fromId: string; toId: string; reason: string }[];
  changeReasons: string[];
  visualAssessment: {
    colorHarmony: string;
    silhouetteBalance: string;
    textureLayering: string;
    occasionSuitability: string;
  };
  stylingTips: string[];
  accessorySuggestions: { itemId: string; reason: string }[];
  warnings: string[];
  verifiedImageIds: string[];
  score: number;
}
export type RefinementGoal =
  "keep" | "accessories" | "fashion" | "creative" | "custom";
export interface RefinementPreferences {
  goal: RefinementGoal;
  customRequest: string;
  keepAnchor: boolean;
}
export interface StylingAction {
  type:
    | "full_tuck"
    | "french_tuck"
    | "half_tuck"
    | "untucked"
    | "sleeve_roll"
    | "cuff_roll"
    | "layering"
    | "belt_placement"
    | "jacket_open"
    | "jacket_closed"
    | "bag_styling"
    | "jewelry_styling"
    | "color_accent"
    | "footwear_styling";
  itemIds: string[];
  title: string;
  instruction: string;
  reason: string;
  condition: string;
  priority: number;
  alternativeGroup: string | null;
}
export interface AnalysisJob {
  id: string;
  model: AiModel;
  state: "paused" | "running" | "complete" | "cancelled" | "quota";
  tasks: { id: string; state: "pending" | "done" | "error"; error?: string }[];
  notBefore?: number;
  updatedAt: string;
}

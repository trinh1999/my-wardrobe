import { z } from "zod";
import {
  analysisSchema,
  lookSchema,
  requestContextSchema,
  refinementSchema,
  refinementOptionsSchema,
} from "./validation";
export const cropSchema = z
  .object({
    x: z.number().min(0).max(99),
    y: z.number().min(0).max(99),
    width: z.number().positive().max(100),
    height: z.number().positive().max(100),
  })
  .refine((c) => c.x + c.width <= 100 && c.y + c.height <= 100);
export const analysisMetadataSchema = z.object({
  profileVersion: z.number().int().min(0).max(100).optional(),
  cropHash: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  data: analysisSchema,
  crop: cropSchema.optional(),
  imageHash: z.string().regex(/^[a-f0-9]{64}$/),
  model: z.string().max(100),
  promptVersion: z.string().max(100),
  analyzedAt: z.string().datetime(),
});
export const aiOutfitSchema = lookSchema.extend({
  refinementOptions: refinementOptionsSchema.optional(),
  requestContext: requestContextSchema.optional(),
  refinement: refinementSchema.optional(),
  originalOutfitId: z.string().min(1).max(100).optional(),
  verification: z.enum(["text", "verified", "unverified"]).optional(),
  ownedSuggestions: z
    .array(
      z.object({
        requested: z.string().max(1500),
        itemIds: z.array(z.string().max(100)).max(100),
      }),
    )
    .max(12)
    .optional(),
  model: z.string().max(100),
  promptVersion: z.string().max(100),
});
export const feedbackSchema = z.object({
  id: z.string().min(1).max(100),
  outfitId: z.string().min(1).max(100),
  rating: z.enum(["like", "dislike"]),
  reason: z.string().max(500),
  itemIds: z.array(z.string().max(100)).max(8),
  style: z.string().max(1500),
  colors: z.array(z.string().regex(/^#[a-f0-9]{6}$/i)).max(8),
  createdAt: z.string().datetime(),
});
// Older backups may contain arbitrary settings. Keep benign legacy keys, never credentials/config.
export function isBackupSetting(key: string) {
  return !/(api.?key|token|secret|authorization|credential|proxy|aiEnabled)/i.test(
    key,
  );
}
export const profileSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().min(1).max(120),
  category: analysisSchema.shape.category,
  subcategory: z.string().max(1500),
  color: analysisSchema.shape.color,
  secondaryColor: analysisSchema.shape.secondaryColor,
  palette: z.array(analysisSchema.shape.color).max(6),
  undertone: z.string().max(1500),
  pattern: z.string().max(1500),
  material: z.string().max(1500),
  materialUncertain: z.boolean(),
  texture: z.string().max(1500),
  silhouette: z.string().max(1500),
  fit: z.string().max(1500),
  length: z.string().max(1500),
  neckline: z.string().max(1500),
  sleeves: z.string().max(1500),
  formality: z.number().int().min(1).max(3),
  styles: z.array(z.string().max(1000)).max(12),
  seasons: z.array(z.string().max(1000)).max(12),
  occasions: z.array(z.string().max(1000)).max(12),
  layeringRole: z.string().max(1500),
  visualWeight: z.string().max(1500),
  highlights: z.array(z.string().max(1500)).max(12),
  pairing: z.array(z.string().max(1500)).max(12),
  avoid: z.array(z.string().max(1500)).max(12),
  confidence: z.number().min(0).max(1).nullable(),
  source: z.enum(["manual", "AI"]),
  status: z.enum(["manual", "ready", "stale"]),
  imageHash: z.string().regex(/^[a-f0-9]{64}$/),
  cropHash: z.string().regex(/^[a-f0-9]{64}$/),
  profileVersion: z.number().int().min(0).max(100),
  modelVersion: z.string().max(100),
  analyzedAt: z.string().datetime().nullable(),
  manualFields: z.array(z.string().max(100)).max(50),
});

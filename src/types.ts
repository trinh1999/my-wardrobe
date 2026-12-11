import type { AnalysisMetadata, AiOutfitMetadata } from "./services/ai/types";
export const categories = [
  "Áo",
  "Quần",
  "Váy",
  "Đầm",
  "Áo khoác",
  "Giày dép",
  "Túi xách",
  "Phụ kiện",
] as const;
export type Category = (typeof categories)[number];
export const styles = [
  "Tối giản",
  "Thanh lịch",
  "Casual",
  "Năng động",
  "Cổ điển",
  "Hàn Quốc",
] as const;
export const seasons = [
  "Quanh năm",
  "Mùa nóng",
  "Mùa lạnh",
  "Giao mùa",
] as const;
export const occasions = [
  "Hằng ngày",
  "Đi làm",
  "Đi chơi",
  "Dự tiệc",
  "Vận động",
] as const;
export const patterns = [
  "Trơn",
  "Kẻ sọc",
  "Caro",
  "Hoa",
  "Họa tiết khác",
] as const;
export interface Clothing {
  id: string;
  name: string;
  category: Category;
  subcategory: string;
  ai?: AnalysisMetadata;
  profile?: import("./services/ai/types").SmartClothingProfile;
  aiCrop?: import("./services/ai/types").ImageCrop;
  image: Blob;
  processedImage?: Blob;
  color: string;
  secondaryColor: string;
  pattern: string;
  material: string;
  styles: string[];
  seasons: string[];
  occasions: string[];
  formality: number;
  notes: string;
  favorite: boolean;
  wearCount: number;
  createdAt: string;
  updatedAt: string;
}
export interface Outfit {
  ai?: AiOutfitMetadata;
  id: string;
  name: string;
  clothingIds: string[];
  score: number;
  reasons: string[];
  tips: string;
  missing: string[];
  notes: string;
  wearCount: number;
  createdAt: string;
  updatedAt: string;
}
export interface WearEntry {
  id: string;
  outfitId: string;
  clothingIds: string[];
  wornAt: string;
}
export interface Setting {
  key: string;
  value: string | number | boolean;
}
export interface RecommendationOptions {
  anchorId?: string;
  occasion: string;
  style: string;
  season: string;
  seed?: number;
}
export interface ImageProcessor {
  readonly name: string;
  isSupported(): Promise<boolean>;
  removeBackground?(image: Blob): Promise<Blob>;
  classify?(image: Blob): Promise<{ category: Category; confidence: number }>;
}

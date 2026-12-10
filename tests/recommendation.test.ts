import { describe, it, expect } from "vitest";
import {
  generateOutfits,
  colorHarmony,
  evaluateOutfit,
  replacementCandidates,
} from "../src/services/recommendation";
import { item, wardrobe } from "./fixtures";
const options = {
  style: "Tối giản",
  occasion: "Hằng ngày",
  season: "Mùa nóng",
  seed: 0,
};
describe("offline recommendations", () => {
  it("returns an honest empty result for an empty wardrobe or invalid anchor", () => {
    expect(generateOutfits([], options)).toEqual([]);
    expect(
      generateOutfits(wardrobe(), { ...options, anchorId: "absent" }),
    ).toEqual([]);
  });
  it("generates 3–5 distinct looks using only real IDs, always preserving any anchor", () => {
    const clothes = wardrobe();
    for (const anchor of clothes) {
      const outfits = generateOutfits(clothes, {
        ...options,
        anchorId: anchor.id,
      });
      expect(outfits.length).toBeGreaterThanOrEqual(3);
      expect(outfits.length).toBeLessThanOrEqual(5);
      expect(
        new Set(outfits.map((o) => [...o.clothingIds].sort().join(","))).size,
      ).toBe(outfits.length);
      outfits.forEach((o) => {
        expect(o.clothingIds).toContain(anchor.id);
        expect(
          o.clothingIds.every((id) => clothes.some((c) => c.id === id)),
        ).toBe(true);
        expect(o.score).toBeGreaterThanOrEqual(0);
        expect(o.score).toBeLessThanOrEqual(100);
        expect(o.reasons.length).toBeGreaterThan(0);
      });
    }
  });
  it("combines a dress OR a top and bottom, never conflicting base pieces", () => {
    generateOutfits(wardrobe(), options).forEach((o) => {
      const clothes = wardrobe().filter((c) => o.clothingIds.includes(c.id));
      expect(
        clothes.filter((c) => ["Áo", "Quần", "Váy", "Đầm"].includes(c.category))
          .length,
      ).toBe(clothes.some((c) => c.category === "Đầm") ? 1 : 2);
    });
  });
  it("reports missing essentials without inventing items", () => {
    const results = generateOutfits([item("one", "Áo")], options);
    expect(results).toHaveLength(1);
    expect(results[0]!.clothingIds).toEqual(["one"]);
    expect(results[0]!.missing).toContain("Quần hoặc váy");
    expect(results[0]!.missing).toContain("Giày dép phù hợp");
  });
  it("does not add a coat in hot weather unless explicitly anchored", () => {
    expect(
      generateOutfits(wardrobe(), options).every(
        (o) => !o.clothingIds.includes("coat"),
      ),
    ).toBe(true);
    expect(
      generateOutfits(wardrobe(), { ...options, anchorId: "coat" }).every((o) =>
        o.clothingIds.includes("coat"),
      ),
    ).toBe(true);
  });
  it("supports analogous, complementary, and neutral color rules", () => {
    expect(colorHarmony("#222222", "#ff2222").score).toBe(10);
    expect(colorHarmony("#ff0000", "#ff5500").score).toBe(10);
    expect(colorHarmony("#ff0000", "#00ffff").score).toBe(8);
    expect(colorHarmony("#ff0000", "#00ff00").score).toBeLessThan(8);
  });
  it("rewards style, occasion, season, low pattern conflict, and matching formality", () => {
    const base = item("top", "Áo");
    const good = item("bottom", "Quần");
    const bad = item("bad", "Quần", {
      styles: ["Cổ điển"],
      occasions: ["Dự tiệc"],
      seasons: ["Mùa lạnh"],
      formality: 3,
      pattern: "Hoa",
    });
    expect(evaluateOutfit([base, good], options).score).toBeGreaterThan(
      evaluateOutfit([{ ...base, pattern: "Caro" }, bad], options).score,
    );
  });
  it("only offers unselected replacements in the same category", () => {
    const clothes = wardrobe(),
      outfit = generateOutfits(clothes, { ...options, anchorId: "top1" })[0]!;
    expect(
      replacementCandidates(clothes, outfit, "top1").every(
        (c) => c.category === "Áo" && !outfit.clothingIds.includes(c.id),
      ),
    ).toBe(true);
  });
  it("changes suggestions on regeneration while retaining uniqueness", () => {
    const a = generateOutfits(wardrobe(), options).map((o) =>
      o.clothingIds.join(","),
    );
    const b = generateOutfits(wardrobe(), { ...options, seed: 1 }).map((o) =>
      o.clothingIds.join(","),
    );
    expect(a).not.toEqual(b);
  });
});

describe("partial accessory-only wardrobes", () => {
  it("never duplicates an anchor or combines two items in the same accessory slot", () => {
    for (const category of [
      "Giày dép",
      "Túi xách",
      "Phụ kiện",
      "Áo khoác",
    ] as const) {
      const clothes = [item("one", category), item("two", category)];
      for (const result of generateOutfits(clothes, {
        ...options,
        anchorId: "one",
      })) {
        expect(new Set(result.clothingIds).size).toBe(
          result.clothingIds.length,
        );
        expect(result.clothingIds).toEqual(["one"]);
        expect(result.missing).toContain("Áo phù hợp");
        expect(result.missing).toContain("Quần hoặc váy");
      }
    }
  });
});

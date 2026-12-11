import { it, expect } from "vitest";
import {
  generateOutfits,
  outfitViolations,
  MIN_OUTFIT_SCORE,
} from "../../src/services/recommendation";
import { qualityCases } from "./quality-fixtures";
import { item } from "../fixtures";
it.each(qualityCases)(
  "$name: returns complete compatible diverse looks rather than filling five",
  ({ clothes, options }) => {
    const results = generateOutfits(clothes, options);
    expect(results.length).toBeGreaterThan(0);
    expect(results.length).toBeLessThanOrEqual(5);
    for (const look of results) {
      const selected = clothes.filter((c) => look.clothingIds.includes(c.id));
      expect(outfitViolations(selected, options)).toEqual([]);
      expect(look.score).toBeGreaterThanOrEqual(MIN_OUTFIT_SCORE);
      expect(
        look.clothingIds.every((id) => clothes.some((c) => c.id === id)),
      ).toBe(true);
    }
    for (let i = 0; i < results.length; i++)
      for (let j = 0; j < i; j++) {
        const a = results[i]!.clothingIds,
          b = results[j]!.clothingIds;
        expect(
          a.filter((id) => b.includes(id)).length / new Set([...a, ...b]).size,
        ).toBeLessThanOrEqual(0.8);
      }
  },
);
it("does not manufacture an outfit for incompatible mandatory patterns, absent base or out-of-season anchor", () => {
  const options = qualityCases[0]!.options;
  expect(
    generateOutfits(
      [
        item("top", "Áo", { pattern: "Hoa" }),
        item("bottom", "Quần", { pattern: "Caro" }),
      ],
      options,
    ),
  ).toEqual([]);
  expect(generateOutfits([item("shoe", "Giày dép")], options)).toEqual([]);
  expect(
    generateOutfits(
      [item("top", "Áo", { seasons: ["Mùa lạnh"] }), item("bottom", "Quần")],
      { ...options, season: "Mùa nóng", anchorId: "top" },
    ),
  ).toEqual([]);
});

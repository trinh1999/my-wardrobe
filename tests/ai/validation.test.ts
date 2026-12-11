import { describe, it, expect } from "vitest";
import {
  parseAnalysis,
  validateStylist,
  jsonSchema,
} from "../../src/services/ai/validation";
import { item, legacyOutfits } from "../fixtures";
import { analysis, options, look } from "./fixtures";
const clothes = [
  item("top", "Áo"),
  item("bottom", "Quần"),
  item("shoe", "Giày dép"),
  item("top2", "Áo"),
  item("dress", "Đầm"),
];
const validate = (outfits = [look()], opts = options) =>
  validateStylist({ outfits, explanation: "" }, clothes, opts);
describe("structured AI output safety", () => {
  it("accepts complete Vietnamese analysis and emits JSON schema", () => {
    expect(parseAnalysis(JSON.stringify(analysis))).toEqual(analysis);
    expect(jsonSchema("analysis")).toHaveProperty("required");
  });
  it("rejects malformed JSON, missing fields and out of range confidence", () => {
    expect(() => validateStylist("not JSON", clothes, options)).toThrow("JSON");
    expect(() => parseAnalysis("```json {}```")).toThrow("JSON");
    expect(() => parseAnalysis({})).toThrow("định dạng");
    expect(() => parseAnalysis({ ...analysis, confidence: 2 })).toThrow();
  });
  it("accepts a complete owned look and a dress look", () => {
    expect(validate().outfits).toHaveLength(1);
    expect(validate([look(["dress", "shoe"])]).outfits).toHaveLength(1);
  });
  it.each([
    ["unknown ID", ["top", "fake", "shoe"]],
    ["duplicate ID", ["top", "bottom", "shoe", "top"]],
    ["incomplete base", ["top", "shoe"]],
    ["conflicting base", ["dress", "top", "bottom", "shoe"]],
  ])("rejects %s", (_, ids) => {
    expect(() => validate([look(ids)])).toThrow();
  });
  it("requires requested anchor and matching anchorItemId", () => {
    expect(() => validate([look()], { ...options, anchorId: "top2" })).toThrow(
      "chủ đạo",
    );
    expect(() => validate([look()], { ...options, anchorId: "top" })).toThrow(
      "chủ đạo",
    );
    expect(
      validate([{ ...look(), anchorItemId: "top" }], {
        ...options,
        anchorId: "top",
      }).outfits,
    ).toHaveLength(1);
  });
  it("requires missing shoes explanation; prevents low quality filler and duplicate looks", () => {
    expect(() => validate([look(["top", "bottom"])])).toThrow("giày");
    expect(() => validate([{ ...look(), score: 40 }])).toThrow("chất lượng");
    expect(() => validate([look(), look()])).toThrow("trùng");
    expect(
      validate([{ ...look(["top", "bottom"]), missingItems: ["Giày phù hợp"] }])
        .outfits,
    ).toHaveLength(1);
  });
  it("permits no result only with explanation", () => {
    expect(() => validate([])).toThrow("giải thích");
    expect(
      validateStylist(
        { outfits: [], explanation: "Chưa đủ đồ" },
        clothes,
        options,
      ).outfits,
    ).toEqual([]);
  });
  it("swaps exactly one same-category item and retains all others", () => {
    const replacement = {
      outfit: legacyOutfits(clothes.slice(0, 3))[0]!,
      itemId: "top",
    };
    expect(
      validate([look(["top2", "bottom", "shoe"])], { ...options, replacement })
        .outfits,
    ).toHaveLength(1);
    expect(() =>
      validate([look(["dress", "shoe"])], { ...options, replacement }),
    ).toThrow("đổi món");
    expect(() => validate([look()], { ...options, replacement })).toThrow(
      "đổi món",
    );
  });
  it("allows explained aesthetic exceptions instead of hard rejecting patterns", () => {
    expect(
      validateStylist(
        { outfits: [look()], explanation: "" },
        clothes.map((c) => ({ ...c, pattern: "Hoa" })),
        options,
      ).outfits,
    ).toHaveLength(1);
  });
});

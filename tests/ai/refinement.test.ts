import { it, expect, vi, afterEach } from "vitest";
import { reactive } from "vue";
import { db } from "../../src/services/database";
import { item } from "../fixtures";
import { look, options } from "./fixtures";
import {
  styleOutfits,
  saveFeedback,
} from "../../src/services/ai/outfitStylist";
import {
  refineOutfit,
  refinementImages,
} from "../../src/services/ai/refineOutfit";
import { validateRefinement } from "../../src/services/ai/validation";
import { geminiBody } from "../../src/services/ai/gemini";
import { AiError } from "../../src/services/ai/errors";
import {
  exportBackup,
  readBackup,
  restoreBackup,
} from "../../src/services/backup";
import type {
  AiRequest,
  RefinementResponse,
} from "../../src/services/ai/types";
import type { Outfit } from "../../src/types";
vi.mock("../../src/services/ai/images", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/services/ai/images")>()),
  thumbnail: vi.fn(async (_blob, id) => ({
    id,
    mimeType: "image/jpeg",
    data: "YWJj",
  })),
}));
const model = "gemini-3.5-flash-lite";
const seed = () => [
  item("top", "Áo"),
  item("bottom", "Quần"),
  item("shoe", "Giày dép"),
  item("bag", "Túi xách"),
  item("top2", "Áo"),
  item("watch", "Phụ kiện"),
];
const ids = ["top", "bottom", "shoe"];
function answer(next = ids, original = ids): RefinementResponse {
  return {
    responseSchemaVersion: 2,
    refinementGoal: "fashion",
    summary: "Giữ phom hiện có, chỉnh cách mặc theo hoàn cảnh.",
    stylingActions: [],
    optionalAccessories: [],
    alternativeSuggestions: [],
    visualFocus: [],
    unavailableAccessories: [],
    originalItemIds: [...original],
    refinedItemIds: [...next],
    keptItemIds: original.filter((id) => next.includes(id)),
    addedItemIds: next.filter((id) => !original.includes(id)),
    removedItemIds: original.filter((id) => !next.includes(id)),
    replacements: [],
    changeReasons:
      next.join() === original.join() ? [] : ["Thêm điểm nhấn phù hợp"],
    visualAssessment: {
      colorHarmony: "Hài hòa",
      silhouetteBalance: "Cân đối",
      textureLayering: "Texture rõ",
      occasionSuitability: "Đúng hoàn cảnh",
    },
    stylingTips: ["Sơ vin nhẹ"],
    accessorySuggestions: [],
    warnings: [],
    verifiedImageIds: [...original],
    score: 62,
  };
}
async function setup() {
  const clothes = seed();
  await db.clothes.bulkPut(clothes);
  const provider = {
    identity: "mock",
    generate: vi.fn(async (_r: AiRequest): Promise<unknown> => ({
      outfits: [{ ...look(), anchorItemId: "bottom" }],
      explanation: "",
    })),
  };
  const original = (
    await styleOutfits(
      clothes,
      { ...options, anchorId: "bottom" },
      provider,
      model,
    )
  ).outfits[0]!;
  provider.generate.mockImplementation(async () => answer());
  provider.generate.mockClear();
  return { clothes, provider, original };
}
const consent = { consentedImageIds: ids };
afterEach(async () => {
  vi.restoreAllMocks();
  for (const t of db.tables) await t.clear();
});
it("captures an immutable original request snapshot without images and without credentials/runtime options", async () => {
  const clothes = seed();
  await db.clothes.bulkPut(clothes);
  const opts = reactive({ ...options, anchorId: "bottom" });
  const provider = {
    identity: "mock",
    generate: vi.fn(async () => ({
      outfits: [{ ...look(), anchorItemId: "bottom" }],
      explanation: "",
    })),
  };
  const o = (await styleOutfits(clothes, opts, provider, model)).outfits[0]!;
  opts.request = "Changed form";
  expect(o.ai?.requestContext?.request).toBe(options.request);
  expect(Object.keys(o.ai!.requestContext!)).not.toContain("bypassCache");
  expect(provider.generate.mock.calls[0]![0].images).toEqual([]);
});
it("refines exactly the selected outfit in one image request, preserving context, reasons, tips and anchor", async () => {
  const { provider, original } = await setup();
  const before = structuredClone(original);
  provider.generate.mockImplementation(async () => answer([...ids, "bag"]));
  const result = await refineOutfit(
    reactive(original),
    provider,
    model,
    consent,
  );
  expect(provider.generate).toHaveBeenCalledTimes(1);
  const request = provider.generate.mock.calls[0]![0];
  expect(request.task).toBe("refinement");
  expect(request.images.map((i) => i.id).sort()).toEqual([...ids].sort());
  const data = JSON.parse(request.prompt.split("DỮ LIỆU ĐẦU VÀO:\n")[1]!);
  expect(data.outfitId).toBe(original.id);
  expect(data.context).toEqual(original.ai!.requestContext);
  expect(data.original.reasons).toEqual(original.reasons);
  expect(data.original.stylingTips).toBe(original.tips);
  expect(data.alternatives.some((p: any) => p.id === "bag")).toBe(true);
  expect(result.outfit.clothingIds).toEqual([...ids, "bag"]);
  expect(result.outfit.ai!.refinement!.verifiedImageIds).not.toContain("bag");
  expect(result.outfit.id).not.toBe(original.id);
  expect(original).toEqual(before);
});
it("allows unchanged items and a lower reference score; saves no photos in the separate refinement cache", async () => {
  const { provider, original } = await setup();
  const result = await refineOutfit(original, provider, model, consent);
  expect(result.outfit.clothingIds).toEqual(ids);
  expect(result.outfit.score).toBe(62);
  const caches = await db.recommendationCache.toArray();
  expect(caches.filter((c) => c.key.startsWith("refine:"))).toHaveLength(1);
  expect(caches.filter((c) => !c.key.startsWith("refine:"))).toHaveLength(1);
  expect(JSON.stringify(caches)).not.toMatch(/YWJj|inlineData|image\/jpeg/);
});
it("reuses refinement cache across stable outfit copies and regenerate explicitly bypasses it", async () => {
  const { provider, original } = await setup();
  await refineOutfit(original, provider, model, consent);
  const hit = await refineOutfit(
    { ...original, id: "another-result-id" },
    provider,
    model,
    consent,
  );
  expect(hit.cacheHit).toBe(true);
  expect(provider.generate).toHaveBeenCalledTimes(1);
  await refineOutfit(original, provider, model, {
    ...consent,
    bypassCache: true,
  });
  expect(provider.generate).toHaveBeenCalledTimes(2);
});
it("invalidates refinement cache on image, crop, metadata, context, model and related feedback changes", async () => {
  const { provider, original, clothes } = await setup();
  await refineOutfit(original, provider, model, consent);
  await db.clothes.update("top", {
    image: new Blob(["new-photo"], { type: "image/jpeg" }),
  });
  expect(
    (await refineOutfit(original, provider, model, consent)).cacheHit,
  ).toBe(false);
  await db.clothes.update("top", {
    aiCrop: { x: 0, y: 0, width: 50, height: 100 },
  });
  expect(
    (await refineOutfit(original, provider, model, consent)).cacheHit,
  ).toBe(false);
  await db.clothes.update("bag", { name: "Túi mới" });
  expect(
    (await refineOutfit(original, provider, model, consent)).cacheHit,
  ).toBe(false);
  const changed = structuredClone(original);
  changed.ai!.requestContext!.weather = "Mưa";
  expect((await refineOutfit(changed, provider, model, consent)).cacheHit).toBe(
    false,
  );
  expect(
    (await refineOutfit(changed, provider, "gemini-3.8-flash", consent))
      .cacheHit,
  ).toBe(false);
  await saveFeedback(original, "like", "Giữ tỷ lệ", clothes);
  expect(
    (await refineOutfit(original, provider, model, consent)).cacheHit,
  ).toBe(false);
  expect(provider.generate).toHaveBeenCalledTimes(7);
});
it.each(["timeout", "network", "quota", "cancel"] as const)(
  "keeps original and never caches a %s response",
  async (kind) => {
    const { provider, original } = await setup();
    const before = structuredClone(original);
    provider.generate.mockRejectedValue(new AiError(kind, "Lỗi kiểm thử"));
    await expect(
      refineOutfit(original, provider, model, consent),
    ).rejects.toThrow("Lỗi kiểm thử");
    expect(original).toEqual(before);
    expect(
      (await db.recommendationCache.toArray()).some((c) => c.refinement),
    ).toBe(false);
  },
);
it("rejects a response after cancellation even when the provider ignores AbortSignal", async () => {
  const { provider, original } = await setup();
  const controller = new AbortController();
  provider.generate.mockImplementation(async () => {
    controller.abort();
    return answer();
  });
  await expect(
    refineOutfit(original, provider, model, {
      ...consent,
      signal: controller.signal,
    }),
  ).rejects.toThrow("Đã hủy");
  expect(
    (await db.recommendationCache.toArray()).some((c) => c.refinement),
  ).toBe(false);
});
it.each(["edit", "delete"])(
  "rejects stale results when the wardrobe changes: %s",
  async (mode) => {
    const { provider, original } = await setup();
    provider.generate.mockImplementation(async () => {
      if (mode === "edit")
        await db.clothes.update("top", { image: new Blob(["edited"]) });
      else await db.clothes.delete("shoe");
      return answer();
    });
    await expect(
      refineOutfit(original, provider, model, consent),
    ).rejects.toThrow("Tủ đồ đã thay đổi");
    expect(
      (await db.recommendationCache.toArray()).some((c) => c.refinement),
    ).toBe(false);
  },
);
it("requires confirmation for the exact image list and a request snapshot before any API call", async () => {
  const { provider, original } = await setup();
  await expect(
    refineOutfit(original, provider, model, { consentedImageIds: [] }),
  ).rejects.toThrow("xác nhận lại");
  const legacy = structuredClone(original);
  delete legacy.ai!.requestContext;
  await expect(refineOutfit(legacy, provider, model, consent)).rejects.toThrow(
    "snapshot",
  );
  expect(provider.generate).not.toHaveBeenCalled();
});
it("prioritizes anchor and core, with at most six unique real photos", async () => {
  const clothes = [
    ...seed(),
    item("coat", "Áo khoác"),
    item("extra", "Phụ kiện"),
  ];
  const o = {
    clothingIds: clothes.map((c) => c.id),
    ai: { requestContext: { anchorId: "extra" } },
  } as Outfit;
  const selected = refinementImages(o, clothes);
  expect(selected).toHaveLength(6);
  expect(selected[0]!.id).toBe("extra");
  expect(selected.some((c) => c.id === "top")).toBe(true);
  expect(new Set(selected.map((c) => c.id)).size).toBe(6);
});
it("validates every change partition, ownership, anchor, core, replacement and verified-image claim", () => {
  const clothes = [
    ...seed(),
    item("bottom2", "Quần"),
    item("shoe2", "Giày dép"),
  ];
  const validate = (r: RefinementResponse) =>
    validateRefinement(
      r,
      ids,
      clothes,
      { ...options, anchorId: "bottom" },
      ids,
    );
  expect(validate(answer()).score).toBe(62);
  const swap = answer(["top2", "bottom", "shoe"]);
  swap.replacements = [
    { fromId: "top", toId: "top2", reason: "Phom rộng hơn" },
  ];
  expect(validate(swap).refinedItemIds).toContain("top2");
  for (const r of [
    answer(["invented", "bottom", "shoe"]),
    answer(["top", "bottom", "shoe", "shoe"]),
    answer(["top", "bottom2", "shoe"]),
    answer(["top2", "bottom2", "shoe2"]),
    answer(["bottom", "shoe"]),
    { ...answer(), addedItemIds: ["bag"] },
    { ...answer(), verifiedImageIds: ["bag"] },
    { ...answer(), accessorySuggestions: [{ itemId: "new-bag", reason: "" }] },
    {
      ...swap,
      replacements: [{ fromId: "shoe", toId: "top2", reason: "Sai" }],
    },
    { ...swap, changeReasons: [] },
  ])
    expect(() => validate(r)).toThrow();
});
it("backs up and restores both selected versions with snapshots, refinement metadata, Proxy and Blob intact", async () => {
  const { provider, original } = await setup();
  const { outfit } = await refineOutfit(original, provider, model, consent);
  const { toPlainData } = await import("../../src/services/cloneable");
  await db.outfits.bulkPut(toPlainData(reactive([original, outfit])));
  const backup = await readBackup(await exportBackup());
  await restoreBackup(reactive(backup), "replace");
  const saved = await db.outfits.get(outfit.id);
  expect(saved?.ai?.refinement).toEqual(outfit.ai!.refinement);
  expect(saved?.ai?.requestContext).toEqual(original.ai!.requestContext);
  expect(await db.outfits.get(original.id)).toBeTruthy();
  expect(await (await db.clothes.get("top"))!.image.text()).toBe(
    await seed()[0]!.image.text(),
  );
  expect(await db.recommendationCache.count()).toBe(0);
});
it("uses a dedicated structured refinement schema without changing provider/model", () => {
  const body = geminiBody({
    task: "refinement",
    model,
    prompt: "Review",
    images: [{ id: "top", mimeType: "image/jpeg", data: "YWJj" }],
  });
  expect(body.generationConfig.responseJsonSchema.properties).toHaveProperty(
    "verifiedImageIds",
  );
  expect(body.generationConfig.responseJsonSchema.properties).toHaveProperty(
    "replacements",
  );
});

it("does not cache malformed refinement responses and creates a separate id for a changed reanalysis", async () => {
  const { provider, original } = await setup();
  provider.generate.mockResolvedValueOnce({ outfits: [look()] });
  await expect(
    refineOutfit(original, provider, model, consent),
  ).rejects.toThrow("sai định dạng");
  expect(
    (await db.recommendationCache.toArray()).some((c) => c.refinement),
  ).toBe(false);
  const first = await refineOutfit(original, provider, model, consent);
  provider.generate.mockResolvedValueOnce({
    ...answer(),
    stylingTips: ["Cách mặc khác"],
  });
  const second = await refineOutfit(original, provider, model, {
    ...consent,
    bypassCache: true,
  });
  expect(second.outfit.id).not.toBe(first.outfit.id);
  expect(original.tips).not.toBe(second.outfit.tips);
});
it("rechecks feedback after waiting and rejects a response for superseded preferences", async () => {
  const { provider, original, clothes } = await setup();
  provider.generate.mockImplementation(async () => {
    await saveFeedback(original, "dislike", "Đã đổi ý", clothes);
    return answer();
  });
  await expect(
    refineOutfit(original, provider, model, consent),
  ).rejects.toThrow("Phản hồi hoặc sở thích đã thay đổi");
  expect(
    (await db.recommendationCache.toArray()).some((c) => c.refinement),
  ).toBe(false);
});

it("normalizes goal/custom preferences and rejects empty custom requests before any API call", async () => {
  const { normalizeRefinement } =
    await import("../../src/services/ai/refinementGoals");
  expect(normalizeRefinement()).toEqual({
    goal: "fashion",
    customRequest: "",
    keepAnchor: true,
  });
  expect(
    normalizeRefinement({
      goal: "custom",
      customRequest: "  Trẻ trung\n hơn  ",
    }).customRequest,
  ).toBe("Trẻ trung hơn");
  const { provider, original } = await setup();
  await expect(
    refineOutfit(original, provider, model, {
      ...consent,
      preferences: { goal: "custom", customRequest: "   " },
    }),
  ).rejects.toThrow("nhập yêu cầu riêng");
  expect(provider.generate).not.toHaveBeenCalled();
});
it.each(["keep", "accessories", "fashion", "creative", "custom"] as const)(
  "supports %s with the original snapshot, one request and bounded images",
  async (goal) => {
    const { provider, original } = await setup();
    provider.generate.mockImplementation(async (request) => {
      const data = JSON.parse(request.prompt.split("DỮ LIỆU ĐẦU VÀO:\n")[1]!);
      expect(data.context).toEqual(original.ai!.requestContext);
      expect(data.refinement).toEqual({
        goal,
        customRequest: "Không muốn sơ vin",
        keepAnchor: true,
      });
      expect(data.alternatives.some((p: any) => p.id === "watch")).toBe(true);
      return {
        ...answer(goal === "accessories" ? [...ids, "bag"] : ids),
        refinementGoal: goal,
        stylingActions: [
          {
            type: "color_accent",
            itemIds: ["top"],
            title: "Tiết chế điểm nhấn",
            instruction: "Giữ áo làm mảng màu chính, các lớp còn lại tiết chế.",
            reason: "Tập trung trọng tâm thị giác.",
            condition: "Thử trước gương để chọn cách thoải mái.",
            priority: 1,
            alternativeGroup: null,
          },
        ],
      };
    });
    const result = await refineOutfit(original, provider, model, {
      ...consent,
      preferences: { goal, customRequest: "Không muốn sơ vin" },
    });
    expect(result.outfit.ai!.refinementOptions?.goal).toBe(goal);
    expect(result.outfit.ai!.refinement!.stylingActions).toHaveLength(1);
    expect(provider.generate).toHaveBeenCalledTimes(1);
    expect(provider.generate.mock.calls[0]![0].images).toHaveLength(3);
    expect(original.clothingIds).toEqual(ids);
  },
);
it("rejects keep mutations and accessories mutations to clothing/shoes without caching or retrying", async () => {
  const { provider, original } = await setup();
  for (const goal of ["keep", "accessories"] as const) {
    provider.generate.mockResolvedValueOnce({
      ...answer(["top2", "bottom", "shoe"]),
      refinementGoal: goal,
    });
    await expect(
      refineOutfit(original, provider, model, {
        ...consent,
        preferences: { goal },
      }),
    ).rejects.toThrow(
      goal === "keep" ? "Giữ nguyên trang phục" : "chỉ được thay đổi",
    );
  }
  expect(provider.generate).toHaveBeenCalledTimes(2);
  expect(
    (await db.recommendationCache.toArray()).some((c) => c.refinement),
  ).toBe(false);
});
it("allows fashion replacements, protects a creative anchor by default and can explicitly unlock it without losing context", async () => {
  const { provider, original } = await setup();
  await db.clothes.put(item("bottom2", "Quần"));
  const fashion = {
    ...answer(["top2", "bottom", "shoe"]),
    replacements: [
      { fromId: "top", toId: "top2", reason: "Đổi điểm nhấn màu có chủ đích" },
    ],
  };
  provider.generate.mockResolvedValueOnce(fashion);
  expect(
    (await refineOutfit(original, provider, model, consent)).outfit.clothingIds,
  ).toContain("top2");
  const creative = {
    ...answer(["top", "bottom2", "shoe"]),
    refinementGoal: "creative" as const,
    replacements: [
      { fromId: "bottom", toId: "bottom2", reason: "Tỷ lệ cân bằng hơn" },
    ],
  };
  provider.generate.mockResolvedValueOnce(creative);
  await expect(
    refineOutfit(original, provider, model, {
      ...consent,
      preferences: { goal: "creative" },
    }),
  ).rejects.toThrow("chủ đạo");
  provider.generate.mockResolvedValueOnce(creative);
  const unlocked = await refineOutfit(original, provider, model, {
    ...consent,
    preferences: { goal: "creative", keepAnchor: false },
  });
  expect(unlocked.outfit.ai!.anchorItemId).toBeNull();
  expect(unlocked.outfit.ai!.requestContext!.anchorId).toBe("bottom");
  await db.outfits.put(unlocked.outfit);
  expect(
    (await readBackup(await exportBackup())).outfits[0]!.ai!.refinementOptions
      ?.keepAnchor,
  ).toBe(false);
});
it("separates cache by goal, normalized custom request and keep-anchor preference; ignores incompatible cached schemas", async () => {
  const { provider, original } = await setup();
  provider.generate.mockImplementation(async (request) => {
    const d = JSON.parse(request.prompt.split("DỮ LIỆU ĐẦU VÀO:\n")[1]!);
    return { ...answer(), refinementGoal: d.refinement.goal };
  });
  await refineOutfit(original, provider, model, consent);
  await refineOutfit(original, provider, model, {
    ...consent,
    preferences: { goal: "keep" },
  });
  await refineOutfit(original, provider, model, {
    ...consent,
    preferences: { customRequest: "  Trẻ   trung\nhơn  " },
  });
  expect(
    (
      await refineOutfit(original, provider, model, {
        ...consent,
        preferences: { customRequest: "Trẻ trung hơn" },
      })
    ).cacheHit,
  ).toBe(true);
  await refineOutfit(original, provider, model, {
    ...consent,
    preferences: { customRequest: "Thanh lịch hơn" },
  });
  await refineOutfit(original, provider, model, {
    ...consent,
    preferences: { keepAnchor: false },
  });
  expect(provider.generate).toHaveBeenCalledTimes(5);
  const cached = (await db.recommendationCache.toArray()).find(
    (c) => c.refinement?.refinementGoal === "keep",
  )!;
  delete cached.refinement!.responseSchemaVersion;
  await db.recommendationCache.put(cached);
  expect(
    (
      await refineOutfit(original, provider, model, {
        ...consent,
        preferences: { goal: "keep" },
      })
    ).cacheHit,
  ).toBe(false);
  expect(provider.generate).toHaveBeenCalledTimes(6);
});
it("validates custom no-tuck/no-heels constraints, action ownership, role and conditional instructions", () => {
  const clothes = [
    ...seed(),
    item("heels", "Giày dép", { subcategory: "Giày cao gót" }),
  ];
  const action = {
    type: "french_tuck" as const,
    itemIds: ["top"],
    title: "Sơ vin phần trước",
    instruction: "Gài phần trước, thả phần sau tự nhiên.",
    reason: "Tạo điểm nhấn eo.",
    condition: "Chỉ khi áo đủ dài và chất liệu phù hợp.",
    priority: 1,
    alternativeGroup: null,
  };
  const validate = (r: RefinementResponse, customRequest = "") =>
    validateRefinement(r, ids, clothes, options, ids, { customRequest });
  expect(() =>
    validate({ ...answer(), stylingActions: [action] }, "Không muốn sơ vin"),
  ).toThrow("không sơ vin");
  expect(() =>
    validate(
      answer(["top", "bottom", "heels"]),
      "Không muốn mang giày cao gót",
    ),
  ).toThrow("cao gót");
  for (const a of [
    { ...action, itemIds: ["fake"] },
    { ...action, itemIds: ["bag"] },
    { ...action, type: "cuff_roll" as const, itemIds: ["shoe"] },
    { ...action, condition: "" },
  ])
    expect(() => validate({ ...answer(), stylingActions: [a] })).toThrow();
  expect(() =>
    validate({ ...answer(), stylingActions: [action] }),
  ).not.toThrow();
  expect(() => validate({ ...answer(), refinementGoal: "keep" })).toThrow(
    "đúng mục tiêu",
  );
});
it("groups mutually exclusive styling options and distinguishes optional/alternative ids from official additions", () => {
  const clothes = seed();
  const a = {
    type: "half_tuck" as const,
    itemIds: ["top"],
    title: "Sơ vin nửa áo",
    instruction: "Gài một bên áo, giữ bên còn lại tự nhiên.",
    reason: "Tạo bất đối xứng có chủ đích.",
    condition: "Áo đủ dài, không quá dày.",
    priority: 1,
    alternativeGroup: "cach-mac-ao",
  };
  const b = { ...a, type: "untucked" as const, title: "Thả vạt áo" };
  const r = {
    ...answer(),
    stylingActions: [a, b],
    optionalAccessories: [
      { itemId: "bag", reason: "Có thể thêm nếu cần mang đồ" },
    ],
    alternativeSuggestions: [
      {
        itemId: "top2",
        replacesItemId: "top",
        reason: "Một lựa chọn màu khác",
      },
    ],
  };
  expect(
    validateRefinement(r, ids, clothes, options, ids).refinedItemIds,
  ).not.toContain("bag");
  expect(() =>
    validateRefinement(
      { ...r, stylingActions: [a, { ...b, alternativeGroup: null }] },
      ids,
      clothes,
      options,
      ids,
    ),
  ).toThrow("lựa chọn");
  expect(() =>
    validateRefinement(
      { ...r, optionalAccessories: [{ itemId: "shoe", reason: "" }] },
      ids,
      clothes,
      options,
      ids,
    ),
  ).toThrow();
  expect(() =>
    validateRefinement(
      {
        ...r,
        alternativeSuggestions: [
          { itemId: "top", replacesItemId: null, reason: "Sai" },
        ],
      },
      ids,
      clothes,
      options,
      ids,
    ),
  ).toThrow();
  expect(() =>
    validateRefinement(
      { ...r, unavailableAccessories: ["Túi xách"] },
      ids,
      clothes,
      options,
      ids,
    ),
  ).toThrow("đang có trong tủ");
});
it("preserves legacy Phase 5.2 saved refinements without stylingActions alongside schema-v2 smart results", async () => {
  const { provider, original } = await setup();
  const legacy = (await refineOutfit(original, provider, model, consent))
    .outfit;
  const r = legacy.ai!.refinement!;
  for (const key of [
    "responseSchemaVersion",
    "refinementGoal",
    "summary",
    "stylingActions",
    "optionalAccessories",
    "alternativeSuggestions",
    "visualFocus",
    "unavailableAccessories",
  ] as const)
    delete r[key];
  await db.outfits.put(legacy);
  const backup = await readBackup(await exportBackup());
  expect(backup.outfits[0]!.ai!.refinement!.stylingActions).toBeUndefined();
  await restoreBackup(reactive(backup), "replace");
  expect((await db.outfits.get(legacy.id))!.ai!.refinement!.score).toBe(62);
});

it("rejects sleeve rolls for a profile confirmed sleeveless", async () => {
  const { buildProfile } = await import("../../src/services/ai/profiles");
  const clothes = seed();
  clothes[0]!.profile = {
    ...(await buildProfile(clothes[0]!)),
    sleeves: "Không tay",
  };
  const action = {
    type: "sleeve_roll" as const,
    itemIds: ["top"],
    title: "Xắn tay",
    instruction: "Xắn tay hai nếp.",
    reason: "Tạo điểm nhấn.",
    condition: "Nếu tay đủ dài.",
    priority: 1,
    alternativeGroup: null,
  };
  expect(() =>
    validateRefinement(
      { ...answer(), stylingActions: [action] },
      ids,
      clothes,
      options,
      ids,
    ),
  ).toThrow("không có tay");
});

it.each([
  {
    name: "repeated optional rows",
    optional: ["watch", "watch"],
    alternatives: [],
    expectedOptional: ["watch"],
    expectedAlternatives: [],
  },
  {
    name: "repeated alternative rows",
    optional: [],
    alternatives: [
      ["bag2", "bag"],
      ["bag2", "bag"],
    ],
    expectedOptional: [],
    expectedAlternatives: [["bag2", "bag"]],
  },
  {
    name: "optional repeated as a generic alternative",
    optional: ["watch", "watch"],
    alternatives: [
      ["watch", null],
      ["watch", null],
    ],
    expectedOptional: ["watch"],
    expectedAlternatives: [],
  },
  {
    name: "explicit replacement repeated as optional",
    optional: ["bag2", "bag2", "watch"],
    alternatives: [
      ["bag2", null],
      ["bag2", "bag"],
      ["bag2", "bag"],
    ],
    expectedOptional: ["watch"],
    expectedAlternatives: [["bag2", "bag"]],
  },
])(
  "keeps a valid refinement with $name without changing its official items or input",
  ({ optional, alternatives, expectedOptional, expectedAlternatives }) => {
    const original = [...ids, "bag"],
      clothes = [...seed(), item("bag2", "Túi xách")],
      raw = {
        ...answer(original, original),
        optionalAccessories: optional.map((itemId) => ({
          itemId,
          reason: "Có thể cân nhắc khi cần.",
        })),
        alternativeSuggestions: alternatives.map(
          ([itemId, replacesItemId]) => ({
            itemId,
            replacesItemId,
            reason: "Một phương án khác, chưa áp dụng.",
          }),
        ),
      },
      snapshot = structuredClone(raw);
    const result = validateRefinement(
      raw,
      original,
      clothes,
      options,
      original,
    );
    expect(result.optionalAccessories!.map((s) => s.itemId)).toEqual(
      expectedOptional,
    );
    expect(
      result.alternativeSuggestions!.map((s) => [s.itemId, s.replacesItemId]),
    ).toEqual(expectedAlternatives);
    expect(result.refinedItemIds).toEqual(original);
    expect(result.addedItemIds).toEqual([]);
    expect(result.score).toBe(raw.score);
    expect(raw).toEqual(snapshot);
    expect(
      validateRefinement(result, original, clothes, options, original),
    ).toEqual(result);
  },
);

it.each([
  {
    name: "invented optional ID",
    optional: [{ itemId: "invented", reason: "Không hợp lệ" }],
    alternatives: [],
  },
  {
    name: "optional item already in the outfit",
    optional: [{ itemId: "bag", reason: "Đã mặc" }],
    alternatives: [],
  },
  {
    name: "invalid duplicate replacement target after a valid row",
    optional: [],
    alternatives: [
      { itemId: "bag2", replacesItemId: "bag", reason: "Hợp lệ" },
      { itemId: "bag2", replacesItemId: "shoe", reason: "Sai danh mục" },
    ],
  },
  {
    name: "invalid generic alternative hidden by a valid optional row",
    optional: [{ itemId: "watch", reason: "Hợp lệ" }],
    alternatives: [
      { itemId: "watch", replacesItemId: "invented", reason: "Không hợp lệ" },
    ],
  },
  {
    name: "wrong optional category hidden by an explicit replacement",
    optional: [{ itemId: "top2", reason: "Không phải phụ kiện" }],
    alternatives: [{ itemId: "top2", replacesItemId: "top", reason: "Hợp lệ" }],
  },
  {
    name: "too many suggestion rows",
    optional: Array(9).fill({ itemId: "watch", reason: "Lặp vượt giới hạn" }),
    alternatives: [],
  },
])(
  "still rejects $name before consolidating suggestions",
  ({ optional, alternatives }) => {
    const original = [...ids, "bag"];
    expect(() =>
      validateRefinement(
        {
          ...answer(original, original),
          optionalAccessories: optional,
          alternativeSuggestions: alternatives,
        },
        original,
        [...seed(), item("bag2", "Túi xách")],
        options,
        original,
      ),
    ).toThrow();
  },
);

it("caches, saves and restores consolidated suggestions after one provider call", async () => {
  const { provider, original } = await setup();
  provider.generate.mockImplementation(async () => ({
    ...answer(),
    optionalAccessories: [
      { itemId: "bag", reason: "Mang đồ" },
      { itemId: "bag", reason: "Lặp" },
    ],
    alternativeSuggestions: [
      { itemId: "bag", replacesItemId: null, reason: "Lặp ở danh sách khác" },
    ],
  }));
  const first = await refineOutfit(original, provider, model, consent);
  const second = await refineOutfit(original, provider, model, consent);
  expect(provider.generate).toHaveBeenCalledTimes(1);
  expect(second.cacheHit).toBe(true);
  expect(second.outfit.ai!.refinement).toEqual(first.outfit.ai!.refinement);
  expect(first.outfit.ai!.refinement!.optionalAccessories).toEqual([
    { itemId: "bag", reason: "Mang đồ" },
  ]);
  expect(first.outfit.ai!.refinement!.alternativeSuggestions).toEqual([]);
  expect(first.outfit.clothingIds).toEqual(original.clothingIds);
  expect(original.ai!.refinement).toBeUndefined();
  await db.outfits.put(first.outfit);
  const backup = await readBackup(await exportBackup());
  await restoreBackup(reactive(backup), "replace");
  expect((await db.outfits.get(first.outfit.id))!.ai!.refinement).toEqual(
    first.outfit.ai!.refinement,
  );
});
it("backup requires complete v2 fields while keeping legacy metadata compatible", async () => {
  const { aiOutfitSchema } = await import("../../src/services/ai/backupData");
  const { provider, original } = await setup();
  const result = await refineOutfit(original, provider, model, consent);
  const data = structuredClone(result.outfit.ai!);
  delete data.refinement!.stylingActions;
  expect(aiOutfitSchema.safeParse(data).success).toBe(false);
  delete data.refinement!.responseSchemaVersion;
  expect(aiOutfitSchema.safeParse(data).success).toBe(true);
});

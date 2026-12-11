import { it, expect, vi, afterEach } from "vitest";
import Dexie from "dexie";
import { reactive } from "vue";
import JSZip from "jszip";
import { db, WardrobeDatabase } from "../../src/services/database";
import { toPlainData } from "../../src/services/cloneable";
import { analyzeClothing } from "../../src/services/ai/clothingAnalysis";
import {
  selectCandidates,
  styleOutfits,
  saveFeedback,
  personalization,
} from "../../src/services/ai/outfitStylist";
import {
  exportBackup,
  readBackup,
  restoreBackup,
} from "../../src/services/backup";
import { imageHash, thumbnail } from "../../src/services/ai/images";
import { analysis, options, look } from "./fixtures";
import { item, legacyOutfits } from "../fixtures";
vi.mock("../../src/services/ai/images", async (original) => ({
  ...(await original<typeof import("../../src/services/ai/images")>()),
  thumbnail: vi.fn(async (_blob, id) => ({
    id,
    mimeType: "image/jpeg",
    data: "YWJj",
  })),
}));
const model = "gemini-3.5-flash-lite";
afterEach(async () => {
  vi.clearAllMocks();
  for (const table of db.tables) await table.clear();
});
it("caches by actual image hash, crop, model and prompt, supports force and cancel", async () => {
  const image = item("top", "Áo").image;
  const provider = {
    identity: "mock",
    generate: vi.fn().mockResolvedValue(analysis),
  };
  const first = await analyzeClothing(image, provider, model);
  expect(first.imageHash).toBe(await imageHash(image));
  await analyzeClothing(image, provider, model);
  expect(provider.generate).toHaveBeenCalledTimes(1);
  await analyzeClothing(image, provider, model, undefined, true);
  await analyzeClothing(image, provider, model, undefined, false, {
    x: 10,
    y: 0,
    width: 90,
    height: 100,
  });
  await analyzeClothing(image, provider, "gemini-3.8-flash");
  expect(provider.generate).toHaveBeenCalledTimes(4);
  expect(await db.aiAnalysis.count()).toBe(3);
  const controller = new AbortController();
  controller.abort();
  await expect(
    analyzeClothing(image, provider, model, controller.signal),
  ).rejects.toThrow("hủy");
});
it("never caches malformed output or cancelled responses", async () => {
  const provider = {
    identity: "mock",
    generate: vi.fn().mockResolvedValue("{}"),
  };
  await expect(
    analyzeClothing(item("x", "Áo").image, provider, model),
  ).rejects.toThrow();
  expect(await db.aiAnalysis.count()).toBe(0);
});
it("can use all existing metadata without a hard 24-item shortlist", () => {
  const clothes = Array.from({ length: 40 }, (_, i) => item("top" + i, "Áo"));
  clothes.push(
    item("bottom", "Quần"),
    item("shoe", "Giày dép"),
    item("winter", "Áo khoác", { seasons: ["Mùa lạnh"] }),
    item("sports", "Phụ kiện", { occasions: ["Vận động"] }),
  );
  const selected = selectCandidates(clothes, {
    ...options,
    season: "Mùa nóng",
    occasion: "Đi làm",
    anchorId: "top39",
  });
  expect(selected.length).toBe(clothes.length);
  expect(selected.map((c) => c.id)).toEqual(
    expect.arrayContaining(["top39", "bottom", "shoe"]),
  );
  expect(selected.some((c) => ["winter", "sports"].includes(c.id))).toBe(true);
});
it("sends profiles with no thumbnails, validates ownership again and saves reactive feedback as context", async () => {
  const clothes = [
    item("top", "Áo"),
    item("bottom", "Quần"),
    item("shoe", "Giày dép"),
  ];
  await db.clothes.bulkPut(clothes);
  const provider = {
    identity: "mock",
    generate: vi.fn().mockResolvedValue({ outfits: [look()], explanation: "" }),
  };
  const result = await styleOutfits(clothes, options, provider, model);
  expect(thumbnail).not.toHaveBeenCalled();
  expect(result.outfits[0]!.ai!.model).toBe(model);
  const request = provider.generate.mock.calls[0]![0] as any;
  expect(request.images).toEqual([]);
  expect(
    JSON.parse(request.prompt.split("DỮ LIỆU ĐẦU VÀO:\n")[1]).wardrobe,
  ).toHaveLength(3);
  await saveFeedback(
    reactive(result.outfits[0]!),
    "dislike",
    "Quá trang trọng",
    reactive(clothes),
  );
  db.close();
  await db.open();
  expect((await personalization()).feedback[0]!.reason).toBe("Quá trang trọng");
  provider.generate.mockImplementation(async () => {
    await db.clothes.delete("top");
    return { outfits: [look()], explanation: "" };
  });
  await expect(styleOutfits(clothes, options, provider, model)).rejects.toThrow(
    "đã thay đổi",
  );
});
it("migrates actual v1 data to v3 without changing Blob, outfits, history or settings", async () => {
  const name = "migration-" + crypto.randomUUID(),
    old = new Dexie(name);
  old.version(1).stores({
    clothes: "id, category, color, createdAt, wearCount, *styles, *seasons",
    outfits: "id, createdAt, wearCount",
    wearHistory: "id, outfitId, wornAt",
    settings: "key",
  });
  await old.table("clothes").put(item("old", "Áo"));
  await old.table("outfits").put(legacyOutfits([item("old", "Áo")])[0]);
  await old.table("wearHistory").put({
    id: "history",
    outfitId: "old-outfit",
    clothingIds: ["old"],
    wornAt: new Date().toISOString(),
  });
  await old.table("settings").put({ key: "example", value: true });
  old.close();
  const upgraded = new WardrobeDatabase(name);
  try {
    await upgraded.open();
    expect(upgraded.verno).toBe(3);
    expect((await upgraded.clothes.get("old"))!.image).toBeInstanceOf(Blob);
    expect(await upgraded.outfits.count()).toBe(1);
    expect(await upgraded.wearHistory.count()).toBe(1);
    expect(await upgraded.settings.get("example")).toBeTruthy();
    expect(await upgraded.aiAnalysis.count()).toBe(0);
    expect(await upgraded.feedback.count()).toBe(0);
  } finally {
    await upgraded.delete();
  }
});
it("exports v3 and roundtrips v2 analysis, crop, feedback and preferences, excludes credentials, preserves atomic rollback", async () => {
  const c = item("top", "Áo", {
    ai: {
      data: analysis,
      imageHash: "a".repeat(64),
      model,
      promptVersion: "v1",
      analyzedAt: new Date().toISOString(),
    },
    aiCrop: { x: 10, y: 0, width: 90, height: 100 },
  });
  await db.clothes.put(c);
  await db.settings.bulkPut([
    { key: "geminiApiKey", value: "TEST-ONLY-CANARY-NOT-A-KEY" },
    { key: "accessToken", value: "TOKEN-CANARY" },
    { key: "preferredStyles", value: "Thanh lịch" },
  ]);
  const outfit = legacyOutfits([c])[0]!;
  await saveFeedback(outfit, "like", "Đẹp", [c]);
  const blob = await exportBackup();
  const zip = await JSZip.loadAsync(await blob.arrayBuffer()),
    text = await zip.file("manifest.json")!.async("string");
  expect(text).not.toContain("CANARY");
  expect(JSON.parse(text).schemaVersion).toBe(3);
  const v2 = JSON.parse(text);
  v2.schemaVersion = 2;
  zip.file("manifest.json", JSON.stringify(v2));
  const backup = await readBackup(await zip.generateAsync({ type: "blob" })),
    target = new WardrobeDatabase("roundtrip-" + crypto.randomUUID());
  try {
    for (const mode of ["merge", "replace"] as const) {
      await restoreBackup(reactive(backup), mode, target);
      expect((await target.clothes.get("top"))!.ai!.data.name).toBe(
        analysis.name,
      );
      expect((await target.clothes.get("top"))!.aiCrop!.x).toBe(10);
      expect(await target.feedback.count()).toBe(1);
      expect(await target.settings.count()).toBe(1);
    }
    const invalid = toPlainData(backup);
    invalid.feedback![0]!.id = undefined as any;
    await expect(restoreBackup(invalid, "replace", target)).rejects.toThrow();
    expect(await target.clothes.count()).toBe(1);
    expect(await target.feedback.count()).toBe(1);
  } finally {
    await target.delete();
  }
});
it("rejects a v2 AI backup whose repeated item IDs conceal a missing owned item", async () => {
  const clothes = [
    item("top", "Áo"),
    item("bottom", "Quần"),
    item("shoe", "Giày dép"),
  ];
  await db.clothes.bulkPut(clothes);
  const outfit = {
    ...legacyOutfits(clothes)[0]!,
    ai: { ...look(), model, promptVersion: "v1" },
  };
  await db.outfits.put(outfit);
  const exported = await exportBackup(),
    zip = await JSZip.loadAsync(await exported.arrayBuffer()),
    manifest = JSON.parse(await zip.file("manifest.json")!.async("string"));
  manifest.outfits[0].ai.itemIds = ["top", "top", "bottom"];
  zip.file("manifest.json", JSON.stringify(manifest));
  await expect(
    readBackup(await zip.generateAsync({ type: "blob" })),
  ).rejects.toThrow("ID outfit AI");
});

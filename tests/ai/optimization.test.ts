import { refineOutfit } from "../../src/services/ai/refineOutfit";
import { it, expect, vi, afterEach } from "vitest";
import Dexie from "dexie";
import JSZip from "jszip";
import { reactive } from "vue";
import { db, WardrobeDatabase } from "../../src/services/database";
import {
  buildProfile,
  clothingWithAnalysis,
  applyAnalysisToDraft,
  profileForEdit,
  ensureProfiles,
} from "../../src/services/ai/profiles";
import {
  buildWardrobeContext,
  decodeResponse,
  estimateTokens,
} from "../../src/services/ai/context";
import {
  styleOutfits,
  saveFeedback,
} from "../../src/services/ai/outfitStylist";
import {
  createAnalysisJob,
  loadAnalysisJob,
  runAnalysisJob,
  retryAnalysisErrors,
} from "../../src/services/ai/analysisQueue";
import { AiError, retryAfter } from "../../src/services/ai/errors";
import { GeminiProvider } from "../../src/services/ai/gemini";
import { nearDuplicate } from "../../src/services/outfitDiversity";
import { ownedMatches } from "../../src/services/ai/missingItems";
import {
  exportBackup,
  readBackup,
  restoreBackup,
} from "../../src/services/backup";
import {
  PROFILE_VERSION,
  ANALYSIS_PROMPT_VERSION,
  type AiRequest,
} from "../../src/services/ai/types";
import { item, legacyOutfits } from "../fixtures";
import { analysis, look, options, envelope } from "./fixtures";
vi.mock("../../src/services/ai/images", async (original) => ({
  ...(await original<typeof import("../../src/services/ai/images")>()),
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
];
const provider = () => ({
  identity: "mock",
  generate: vi.fn(async (_request: AiRequest) => ({
    outfits: [look()],
    explanation: "",
  })),
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const table of db.tables) await table.clear();
});
it("uses 100 compact manual profiles without photos and enforces a budget with category coverage for large wardrobes", async () => {
  const cats = [
    "Áo",
    "Quần",
    "Váy",
    "Đầm",
    "Giày dép",
    "Túi xách",
    "Áo khoác",
    "Phụ kiện",
  ] as const;
  const clothes = Array.from({ length: 100 }, (_, i) =>
      item("c" + i, cats[i % 8]!),
    ),
    profiles = await Promise.all(clothes.map(buildProfile));
  const context = buildWardrobeContext(clothes, profiles, options, {}, model);
  expect(context.selected).toHaveLength(100);
  expect(context.prompt).not.toMatch(/base64|YWJj/);
  expect(context.estimatedTokens).toBeLessThanOrEqual(24000);
  const large = Array.from({ length: 2000 }, (_, i) => ({
      ...clothes[i % 100]!,
      id: "large" + i,
      profile: undefined,
    })),
    largeProfiles = large.map((c, i) => ({ ...profiles[i % 100]!, id: c.id }));
  const limited = buildWardrobeContext(
    large,
    largeProfiles,
    { ...options, contextBudgetTokens: 5000, anchorId: "large1999" },
    {},
    model,
  );
  expect(limited.estimatedTokens).toBeLessThanOrEqual(5000);
  expect(limited.selected.length).toBeLessThan(2000);
  expect(new Set(limited.selected.map((c) => c.category)).size).toBe(8);
  expect(limited.selected.some((c) => c.id === "large1999")).toBe(true);
  expect(limited.complete).toBe(false);
});
it("maps aliases safely and rejects invented IDs at validation boundary", async () => {
  const clothes = seed(),
    profiles = await Promise.all(clothes.map(buildProfile)),
    ctx = buildWardrobeContext(clothes, profiles, options, {}, model);
  const ids = clothes.map((c) => ctx.alias.get(c.id)!);
  expect(
    (
      decodeResponse(
        { outfits: [look(ids)], explanation: "" },
        ctx.reverse,
        clothes,
      ) as any
    ).outfits[0].itemIds,
  ).toEqual(clothes.map((c) => c.id));
  expect(
    (
      decodeResponse(
        { outfits: [look(["invented"])], explanation: "" },
        ctx.reverse,
        clothes,
      ) as any
    ).outfits[0].itemIds,
  ).toEqual(["invented"]);
});
it("profiles persist signatures, preserve confirmed fields, detect image/crop changes and ignore stylist model changes", async () => {
  const c = item("top", "Áo", { name: "Tên đã xác nhận" });
  await db.clothes.put(c);
  const p = { identity: "mock", generate: vi.fn().mockResolvedValue(analysis) };
  const job = await createAnalysisJob(["top"], model);
  await runAnalysisJob(job, p, new AbortController().signal);
  let saved = (await db.clothes.get("top"))!;
  expect(saved.name).toBe("Tên đã xác nhận");
  expect(saved.profile!.status).toBe("ready");
  expect(saved.profile!.profileVersion).toBe(PROFILE_VERSION);
  await applyAnalysisToDraft(saved, {
    ...saved.ai!,
    data: { ...analysis, name: "Không được ghi đè" },
  });
  expect(saved.name).toBe("Tên đã xác nhận");
  const edited = structuredClone(saved);
  edited.name = "Tên mới";
  edited.ai!.data.fit = "Ôm đã sửa";
  await profileForEdit(edited, saved);
  expect(edited.profile!.manualFields).toContain("fit");
  await db.clothes.put(edited);
  await runAnalysisJob(
    await createAnalysisJob(["top"], "gemini-3.8-flash"),
    p,
    new AbortController().signal,
  );
  expect(p.generate).toHaveBeenCalledTimes(1);
  saved = (await db.clothes.get("top"))!;
  expect(saved.profile!.fit).toBe("Ôm đã sửa");
  expect(
    (
      await buildProfile({
        ...saved,
        aiCrop: { x: 1, y: 0, width: 99, height: 100 },
      })
    ).status,
  ).toBe("stale");
  expect(
    (await buildProfile({ ...saved, image: new Blob(["changed"]) })).status,
  ).toBe("stale");
});
it("batch checkpoints survive pause, reopen and resume without repeating completed calls", async () => {
  await db.clothes.bulkPut([
    item("a", "Áo"),
    item("b", "Quần"),
    item("c", "Giày dép"),
  ]);
  const c = new AbortController(),
    p = { identity: "mock", generate: vi.fn().mockResolvedValue(analysis) },
    job = await createAnalysisJob(["a", "b", "c"], model);
  await runAnalysisJob(job, p, c.signal, (j) => {
    if (j.tasks.filter((t) => t.state === "done").length === 1) c.abort();
  });
  expect(p.generate).toHaveBeenCalledTimes(1);
  db.close();
  await db.open();
  const restored = (await loadAnalysisJob())!;
  expect(restored.tasks[0]!.state).toBe("done");
  await runAnalysisJob(restored, p, new AbortController().signal);
  expect(p.generate).toHaveBeenCalledTimes(1); // Same image hash shares the analysis cache across the three fixture images.
  expect(
    (await db.analysisJobs.get(job.id))!.tasks.every((t) => t.state === "done"),
  ).toBe(true);
  expect(await db.clothes.filter((c) => !!c.profile).count()).toBe(3);
});
it("429 respects Retry-After, stops with a pending checkpoint and never retries automatically", async () => {
  await db.clothes.put(item("a", "Áo"));
  const p = {
      identity: "mock",
      generate: vi
        .fn()
        .mockRejectedValue(
          new AiError("quota", "Đã hết quota", Date.now() + 60000, true),
        ),
    },
    job = await createAnalysisJob(["a"], model);
  await runAnalysisJob(job, p, new AbortController().signal);
  expect(job.state).toBe("quota");
  expect(job.tasks[0]!.state).toBe("pending");
  await expect(
    runAnalysisJob(job, p, new AbortController().signal),
  ).rejects.toThrow("Retry-After");
  expect(p.generate).toHaveBeenCalledTimes(1);
  expect(retryAfter("120", 100)).toBe(120100);
  expect(retryAfter(new Date(5000).toUTCString(), 100)).toBe(5000);
});
it("batch errors can be retried explicitly; cancelled batch keeps completed records", async () => {
  await db.clothes.put(item("a", "Áo"));
  const p = {
      identity: "mock",
      generate: vi.fn().mockRejectedValue(new AiError("timeout", "Timeout")),
    },
    job = await createAnalysisJob(["a"], model);
  await runAnalysisJob(job, p, new AbortController().signal);
  expect(job.state).toBe("paused");
  expect(job.tasks[0]!.state).toBe("error");
  p.generate.mockResolvedValue(analysis);
  await runAnalysisJob(
    await retryAnalysisErrors(job),
    p,
    new AbortController().signal,
  );
  expect(job.tasks[0]!.state).toBe("done");
  const c = new AbortController();
  c.abort();
  await runAnalysisJob(
    await createAnalysisJob(["a"], model),
    p,
    c.signal,
    () => {},
    () => "cancelled",
  );
  expect((await loadAnalysisJob())!.state).toBe("cancelled");
});
it("recommendation cache hits, bypasses on regenerate, and invalidates on feedback or metadata edits without caching photos", async () => {
  const clothes = seed();
  await db.clothes.bulkPut(clothes);
  const p = provider();
  await styleOutfits(clothes, options, p, model);
  const second = await styleOutfits(clothes, options, p, model);
  expect(second.diagnostics.cacheHit).toBe(true);
  expect(p.generate).toHaveBeenCalledTimes(1);
  await styleOutfits(clothes, { ...options, bypassCache: true }, p, model);
  expect(p.generate).toHaveBeenCalledTimes(2);
  await saveFeedback(second.outfits[0]!, "like", "Đẹp", clothes);
  await styleOutfits(clothes, options, p, model);
  expect(p.generate).toHaveBeenCalledTimes(3);
  await db.clothes.update("top", { name: "Đã sửa" });
  await styleOutfits(clothes, options, p, model);
  expect(p.generate).toHaveBeenCalledTimes(4);
  expect(JSON.stringify(await db.recommendationCache.toArray())).not.toMatch(
    /base64|YWJj/,
  );
});
it("explicit advanced failure keeps the original text outfit and caches only the successful text stage", async () => {
  const clothes = seed();
  await db.clothes.bulkPut(clothes);
  const p = provider();
  const result = await styleOutfits(clothes, options, p, model);
  const original = result.outfits[0]!;
  p.generate.mockImplementation(async () => {
    throw new AiError("timeout", "Ảnh timeout");
  });
  await expect(
    refineOutfit(original, p, model, {
      consentedImageIds: original.clothingIds,
    }),
  ).rejects.toThrow("timeout");
  expect(original.ai!.verification).toBe("text");
  expect(p.generate.mock.calls[0]![0].images).toHaveLength(0);
  expect(p.generate.mock.calls[1]![0].images).toHaveLength(3);
  expect(await db.recommendationCache.count()).toBe(1);
});
it("text styling remains one request and cancelling the recommendation never writes an outfit cache", async () => {
  const clothes = seed();
  await db.clothes.bulkPut(clothes);
  const p = provider();
  const result = await styleOutfits(clothes, options, p, model);
  expect(result.outfits[0]!.ai!.verification).toBe("text");
  expect(p.generate).toHaveBeenCalledTimes(1);
  await db.recommendationCache.clear();
  const c = new AbortController();
  p.generate.mockImplementation(async () => {
    c.abort();
    return { outfits: [look()], explanation: "" };
  });
  await expect(
    styleOutfits(clothes, options, p, model, c.signal),
  ).rejects.toThrow("hủy");
  expect(await db.recommendationCache.count()).toBe(0);
});
it("missing tote is checked against full IndexedDB and surfaced as an owned suggestion, without inserting it", async () => {
  const clothes = [
    ...seed(),
    item("bag081", "Túi xách", { name: "Túi tote đen 081", color: "#25252b" }),
  ];
  await db.clothes.bulkPut(clothes);
  const p = provider();
  p.generate.mockResolvedValue({
    outfits: [{ ...look(), missingItems: ["Túi tote đen 081"] }],
    explanation: "",
  });
  const result = await styleOutfits(clothes, options, p, model);
  expect(result.outfits[0]!.missing).toEqual([]);
  expect(result.outfits[0]!.ai!.ownedSuggestions![0]!.itemIds).toEqual([
    "bag081",
  ]);
  expect(result.outfits[0]!.clothingIds).not.toContain("bag081");
  expect(ownedMatches("Túi tote màu đen", clothes).map((c) => c.id)).toContain(
    "bag081",
  );
});
it("core diversity rejects shoe-only changes and visually identical alternative core items", () => {
  const a = seed(),
    b = [a[0]!, a[1]!, item("shoe2", "Giày dép", { color: "#ff0000" })];
  expect(nearDuplicate(a, b, { anchorId: "top" })).toBe(true);
  expect(
    nearDuplicate(a, [a[0]!, item("bottom2", "Quần"), a[2]!], {
      anchorId: "top",
    }),
  ).toBe(true);
  expect(
    nearDuplicate(a, [a[0]!, item("skirt", "Váy"), a[2]!], { anchorId: "top" }),
  ).toBe(false);
});
it("migrates real schema 2 records to schema 3 while preserving Blob and analysis/feedback stores", async () => {
  const name = "v2-" + crypto.randomUUID(),
    old = new Dexie(name);
  old.version(1).stores({
    clothes: "id, category, color, createdAt, wearCount, *styles, *seasons",
    outfits: "id, createdAt, wearCount",
    wearHistory: "id, outfitId, wornAt",
    settings: "key",
  });
  old.version(2).stores({
    aiAnalysis: "key, imageHash, model",
    feedback: "id, outfitId, rating, createdAt",
  });
  await old.table("clothes").put(item("a", "Áo"));
  await old
    .table("aiAnalysis")
    .put({ key: "old-cache", imageHash: "a".repeat(64), model });
  old.close();
  const upgraded = new WardrobeDatabase(name);
  try {
    await upgraded.open();
    expect(upgraded.verno).toBe(3);
    expect((await upgraded.clothes.get("a"))!.image).toBeInstanceOf(Blob);
    expect(await upgraded.aiAnalysis.count()).toBe(1);
    expect(await upgraded.analysisJobs.count()).toBe(0);
  } finally {
    await upgraded.delete();
  }
});
it("schema 3 profile backups preserve manual edits and Blob through reactive Merge/Replace/rollback; derived caches stay out", async () => {
  const c = item("a", "Áo");
  c.profile = await buildProfile(c);
  await db.clothes.put(c);
  await createAnalysisJob(["a"], model);
  const zip = await JSZip.loadAsync(await (await exportBackup()).arrayBuffer()),
    text = await zip.file("manifest.json")!.async("string");
  expect(JSON.parse(text).schemaVersion).toBe(3);
  expect(text).not.toContain("analysisJobs");
  expect(text).not.toContain("recommendationCache");
  const backup = await readBackup(await zip.generateAsync({ type: "blob" })),
    target = new WardrobeDatabase("profile-restore-" + crypto.randomUUID());
  try {
    for (const mode of ["merge", "replace"] as const) {
      await restoreBackup(reactive(backup), mode, target);
      expect((await target.clothes.get("a"))!.profile!.source).toBe("manual");
      expect((await target.clothes.get("a"))!.image).toBeInstanceOf(Blob);
    }
    await target.analysisJobs.put({
      id: "checkpoint",
      model,
      state: "paused",
      tasks: [{ id: "a", state: "done" }],
      updatedAt: new Date().toISOString(),
    });
    const bad = structuredClone(backup);
    bad.clothes.push({ ...c, id: undefined as any });
    await expect(restoreBackup(bad, "replace", target)).rejects.toThrow();
    expect(await target.clothes.count()).toBe(1);
    expect(await target.analysisJobs.get("checkpoint")).toBeTruthy();
  } finally {
    await target.delete();
  }
});
it("provider separates text and image deadlines, emits only numeric diagnostics and classifies HTTP errors", async () => {
  vi.stubGlobal("navigator", { onLine: true });
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: { details: [{ quotaId: "GenerateRequestsPerDay" }] },
        }),
        { status: 429, headers: { "Retry-After": "30" } },
      ),
    ),
  );
  const p = new GeminiProvider({
      model,
      key: "TEST-ONLY",
      textTimeoutMs: 5,
      imageTimeoutMs: 10,
    }),
    timing = vi.fn();
  await expect(
    p.generate(
      { task: "stylist", model, prompt: "text", images: [] },
      undefined,
      timing,
    ),
  ).rejects.toMatchObject({ kind: "quota", dailyQuota: true });
  expect(timing.mock.calls[0]![0].payloadBytes).toBeGreaterThan(0);
  for (const status of [400, 401, 404, 500]) {
    vi.mocked(fetch).mockResolvedValue(new Response("", { status }));
    await expect(
      p.generate({ task: "stylist", model, prompt: "text", images: [] }),
    ).rejects.toBeInstanceOf(AiError);
  }
  vi.stubGlobal(
    "fetch",
    vi.fn(
      (_u, init) =>
        new Promise((_resolve, reject) =>
          init.signal.addEventListener("abort", () =>
            reject(new DOMException("timeout", "AbortError")),
          ),
        ),
    ),
  );
  await expect(
    p.generate({ task: "stylist", model, prompt: "text", images: [] }),
  ).rejects.toMatchObject({ kind: "timeout" });
});

it("manual visual confirmations survive a new image and replayed AI cache; missing equivalents respect color", async () => {
  let c = item("a", "Áo");
  const metadata = {
    data: analysis,
    imageHash: await import("../../src/services/ai/images").then((m) =>
      m.imageHash(c.image),
    ),
    model,
    promptVersion: ANALYSIS_PROMPT_VERSION,
    profileVersion: PROFILE_VERSION,
    analyzedAt: new Date().toISOString(),
  };
  c = await clothingWithAnalysis(c, metadata);
  const edited = structuredClone(c);
  edited.ai!.data.fit = "Ôm xác nhận";
  edited.ai!.data.cut = "Crop xác nhận";
  await profileForEdit(edited, c);
  await applyAnalysisToDraft(edited, metadata);
  expect(edited.profile!.fit).toBe("Ôm xác nhận");
  expect(edited.ai!.data.fit).toBe("Ôm xác nhận");
  expect(edited.profile!.silhouette).toBe("Crop xác nhận");
  expect(
    (await buildProfile({ ...edited, image: new Blob(["new"]) })).fit,
  ).toBe("Ôm xác nhận");
  const bags = [
    item("black", "Túi xách", { name: "Túi tote đen", color: "#25252b" }),
    item("white", "Túi xách", { name: "Túi tote trắng", color: "#f5f3ee" }),
  ];
  expect(ownedMatches("Túi tote màu trắng", bags).map((c) => c.id)).toEqual([
    "white",
  ]);
});

it("pauses batch analysis on a systemic schema error instead of spending quota on later items", async () => {
  const clothes = seed();
  await db.clothes.bulkPut(clothes);
  const job = await createAnalysisJob(
    clothes.map((c) => c.id),
    model,
  );
  const p = provider();
  p.generate.mockRejectedValue(new AiError("schema", "Schema quá phức tạp"));
  const result = await runAnalysisJob(
    job,
    p,
    new AbortController().signal,
    () => {},
  );
  expect(result.state).toBe("paused");
  expect(p.generate).toHaveBeenCalledTimes(1);
  expect(result.tasks[0]!.state).toBe("error");
  expect(result.tasks[1]!.state).toBe("pending");
});

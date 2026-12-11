import { test, expect, type Page } from "@playwright/test";
import path from "node:path";
import { readFile, readdir, writeFile } from "node:fs/promises";
import JSZip from "jszip";
import { analysis, look, envelope } from "../ai/fixtures";
const CANARY = "TEST-ONLY-SESSION-CANARY-NOT-A-GOOGLE-KEY";
const api = "https://generativelanguage.googleapis.com/**";
test.beforeEach(async ({ context }) => {
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return ["127.0.0.1", "localhost"].includes(url.hostname) ||
      ["data:", "blob:"].includes(url.protocol)
      ? route.continue()
      : route.abort();
  });
});
async function enable(page: Page) {
  await page.goto("/#/settings");
  await page
    .getByRole("combobox", { name: "Kết nối AI", exact: true })
    .selectOption("byok");
  await page.getByLabel("Gemini API key cá nhân", { exact: true }).fill(CANARY);
  await page.getByLabel("Tôi đồng ý gửi ảnh món đồ", { exact: false }).check();
  await page
    .getByRole("button", { name: "Bật AI cho phiên này", exact: true })
    .click();
  await expect(
    page.getByText("AI đang bật trong phiên", { exact: false }),
  ).toBeVisible();
  await expect(page.locator("input[type=password]")).toHaveCount(0);
}
async function upload(page: Page, name: string, category: string, save = true) {
  await page.getByRole("button", { name: "Thêm quần áo", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog
    .locator("input[type=file]")
    .first()
    .setInputFiles(path.join(process.cwd(), "tests/fixtures", name + ".jpg"));
  await expect(dialog.getByLabel("Tên món đồ")).toBeVisible();
  await dialog
    .getByRole("combobox", { name: "Danh mục", exact: true })
    .selectOption(category);
  if (save) {
    await dialog
      .getByRole("button", { name: "Lưu vào tủ đồ", exact: true })
      .click();
    await expect(dialog).not.toBeVisible();
  }
  return dialog;
}
async function table(page: Page, name: string) {
  return page.evaluate(
    (name) =>
      new Promise<any[]>((resolve, reject) => {
        const open = indexedDB.open("my-wardrobe");
        open.onsuccess = () => {
          const db = open.result,
            query = db.transaction(name).objectStore(name).getAll();
          query.onsuccess = () => {
            resolve(query.result);
            db.close();
          };
          query.onerror = () => reject(query.error);
        };
      }),
    name,
  );
}
async function actualId(page: Page, alias: string) {
  if (!/^w\d+$/.test(alias)) return alias;
  return (await table(page, "clothes")).sort((a, b) =>
    a.id.localeCompare(b.id),
  )[Number(alias.slice(1)) - 1].id;
}
function parseInput(body: any) {
  const prompt = body.contents[0].parts[0].text;
  return JSON.parse(prompt.split("DỮ LIỆU ĐẦU VÀO:\n")[1]);
}
function responseFor(body: any) {
  const data = parseInput(body),
    w = data.wardrobe;
  let ids: string[];
  if (data.choices.replacement) {
    const swap = data.choices.replacement,
      old = w.find((c: any) => c.id === swap.itemId);
    ids = swap.outfit.clothingIds.filter((id: string) => id !== swap.itemId);
    ids.push(
      w.find(
        (c: any) =>
          c.category === old.category &&
          !swap.outfit.clothingIds.includes(c.id),
      ).id,
    );
  } else
    ids = ["Áo", "Quần", "Giày dép"].map(
      (cat) => w.find((c: any) => c.category === cat).id,
    );
  return {
    outfits: [{ ...look(ids), anchorItemId: data.choices.anchorId ?? null }],
    explanation: "Một bản phối phù hợp, không tạo thêm cho đủ số lượng.",
  };
}
function refinementFor(data: any, next = data.originalItemIds) {
  const original = data.originalItemIds;
  return {
    responseSchemaVersion: 2,
    refinementGoal: data.refinement?.goal ?? "fashion",
    summary: "Giữ tinh thần ban đầu, tạo điểm nhấn bằng cách mặc cụ thể.",
    stylingActions: [
      {
        type: "color_accent",
        itemIds: [next[0]],
        title: "Tạo điểm nhấn màu",
        instruction:
          "Giữ mảng màu của món này rõ, tiết chế các lớp xung quanh.",
        reason: "Tạo trọng tâm thị giác.",
        condition: "Chỉ áp dụng nếu bạn thấy thoải mái khi thử trước gương.",
        priority: 1,
        alternativeGroup: null,
      },
    ],
    optionalAccessories: [],
    alternativeSuggestions: [],
    visualFocus: ["Điểm nhấn trên phần chính"],
    unavailableAccessories: [],
    originalItemIds: original,
    refinedItemIds: next,
    keptItemIds: original.filter((id: string) => next.includes(id)),
    addedItemIds: next.filter((id: string) => !original.includes(id)),
    removedItemIds: original.filter((id: string) => !next.includes(id)),
    replacements: [],
    changeReasons: ["Giữ tinh thần ban đầu, hoàn thiện phụ kiện"],
    visualAssessment: {
      colorHarmony: "Màu thực tế hài hòa",
      silhouetteBalance: "Tỷ lệ cân đối",
      textureLayering: "Texture phù hợp",
      occasionSuitability: "Hợp hoàn cảnh",
    },
    stylingTips: ["Sơ vin nhẹ, xắn tay áo"],
    accessorySuggestions: [],
    warnings: [],
    verifiedImageIds: data.verifiedImageIds,
    score: 81,
  };
}
test("image analysis: opt-in, actual crop/thumbnail, review/edit, cache, cancel edit and session privacy", async ({
  page,
}) => {
  let calls = 0;
  const bodies: any[] = [];
  await page.route(api, async (route) => {
    calls++;
    bodies.push(route.request().postDataJSON());
    expect(route.request().headers()["x-goog-api-key"]).toBe(CANARY);
    await route.fulfill({ json: envelope(analysis) });
  });
  await enable(page);
  const dialog = await upload(page, "ao-trang", "Áo", false);
  await expect(
    dialog.getByRole("button", { name: "AI phân tích ảnh", exact: true }),
  ).toBeDisabled();
  expect(calls).toBe(0);
  await dialog
    .getByText("Cắt vùng ảnh gửi AI (không đổi ảnh gốc)", { exact: true })
    .click();
  await dialog.getByLabel("Chiều rộng (%)", { exact: true }).fill("50");
  await dialog.getByLabel("Chiều rộng (%)", { exact: true }).press("Tab");
  await dialog.getByLabel("Tôi đã kiểm tra vùng ảnh", { exact: false }).check();
  await dialog
    .getByRole("button", { name: "AI phân tích ảnh", exact: true })
    .click();
  await expect(
    dialog.getByRole("heading", { name: /Kết quả AI/ }),
  ).toBeVisible();
  expect(calls).toBe(1);
  const dimensions = await page.evaluate(
    async (base64) => {
      const blob = await (
          await fetch("data:image/jpeg;base64," + base64)
        ).blob(),
        image = await createImageBitmap(blob);
      return { w: image.width, h: image.height };
    },
    bodies[0].contents[0].parts.find((p: any) => p.inlineData).inlineData.data,
  );
  expect(Math.max(dimensions.w, dimensions.h)).toBeLessThanOrEqual(640);
  expect(dimensions.w).toBeLessThan(dimensions.h);
  await dialog
    .getByLabel("Tên trang phục", { exact: true })
    .fill("Sơ mi đã duyệt");
  await dialog
    .getByRole("button", { name: "Áp dụng vào form để chỉnh sửa" })
    .click();
  await expect(dialog.getByLabel("Tên món đồ")).toHaveValue("Sơ mi đã duyệt");
  await dialog
    .getByRole("button", { name: "Lưu vào tủ đồ", exact: true })
    .click();
  await page.goto("/#/wardrobe");
  await page
    .getByRole("button", { name: "Xem Sơ mi đã duyệt", exact: true })
    .click();
  await page.getByLabel("Tôi đã kiểm tra vùng ảnh", { exact: false }).check();
  await page
    .getByRole("button", { name: "AI phân tích ảnh", exact: true })
    .click();
  await expect(page.getByRole("heading", { name: /Kết quả AI/ })).toBeVisible();
  expect(calls).toBe(1);
  await page.getByRole("button", { name: "Bỏ kết quả", exact: true }).click();
  await page.getByLabel("Kiểu dáng", { exact: true }).fill("THAY ĐỔI CHƯA LƯU");
  await page.getByRole("button", { name: "Đóng", exact: true }).click();
  if (
    await page.getByRole("button", { name: "Bỏ thay đổi", exact: true }).count()
  )
    await page
      .getByRole("button", { name: "Bỏ thay đổi", exact: true })
      .click();
  const records = await table(page, "clothes");
  expect(records[0].ai.data.cut).toBe(analysis.cut);
  expect(records[0].aiCrop.width).toBe(50);
  expect(await table(page, "aiAnalysis")).toHaveLength(1);
  expect(JSON.stringify(await table(page, "settings"))).not.toContain(CANARY);
  expect(
    await page.evaluate(() =>
      JSON.stringify({ ...localStorage, ...sessionStorage }),
    ),
  ).not.toContain(CANARY);
  await page.reload();
  await page.goto("/#/settings");
  await expect(
    page.getByRole("button", { name: "Bật AI cho phiên này", exact: true }),
  ).toBeVisible();
  expect(calls).toBe(1);
});
test("AI stylist: real ID images, anchor, context feedback, regenerate, whole-look swap, backup privacy and mobile", async ({
  page,
}) => {
  const requests: any[] = [];
  await page.route(api, async (route) => {
    const body = route.request().postDataJSON();
    requests.push(body);
    await route.fulfill({ json: envelope(responseFor(body)) });
  });
  await enable(page);
  for (const [name, cat] of [
    ["ao-trang", "Áo"],
    ["ao-linen", "Áo"],
    ["quan-den", "Quần"],
    ["giay", "Giày dép"],
  ])
    await upload(page, name!, cat!);
  await page.goto("/#/style");
  await page.getByRole("button", { name: "AI Stylist", exact: true }).click();
  await page
    .getByRole("combobox", { name: "Món đồ chủ đạo", exact: true })
    .selectOption({ label: "quan-den" });
  await page
    .getByLabel("Bạn muốn mặc như thế nào?", { exact: true })
    .fill("Thanh lịch, trẻ trung cho cuối tuần");
  await page
    .getByLabel("Thời tiết nhập thủ công", { exact: true })
    .fill("28°C, nắng");
  await page
    .getByRole("button", { name: "AI phối đồ cho tôi", exact: true })
    .click();
  await expect(page.locator(".outfit-card")).toHaveCount(1);
  expect(requests).toHaveLength(1);
  const data = parseInput(requests[0]);
  expect(data.choices.request).toContain("Thanh lịch");
  expect(
    requests[0].contents[0].parts.filter((p: any) => p.inlineData),
  ).toHaveLength(0);
  const card = page.locator(".outfit-card");
  await card
    .getByLabel("Lý do chưa thích (tùy chọn)", { exact: true })
    .fill("Muốn nhẹ nhàng hơn");
  await card.getByRole("button", { name: "Không thích", exact: true }).click();
  await expect(
    card.getByRole("button", { name: "Không thích", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  expect((await table(page, "feedback"))[0].reason).toBe("Muốn nhẹ nhàng hơn");
  await page
    .getByRole("button", { name: "Yêu cầu AI phối lại", exact: true })
    .click();
  await expect.poll(() => requests.length).toBe(2);
  expect(parseInput(requests[1]).preferences.feedback[0].reason).toBe(
    "Muốn nhẹ nhàng hơn",
  );
  await expect(
    card.getByRole("combobox", { name: "Món muốn đổi bằng AI", exact: true }),
  ).toBeVisible();
  const original = parseInput(requests[1]),
    top = original.wardrobe.find((c: any) => c.category === "Áo").id;
  await card
    .getByRole("combobox", { name: "Món muốn đổi bằng AI", exact: true })
    .selectOption(await actualId(page, top));
  await card
    .getByRole("button", {
      name: "Đổi một món bằng AI và đánh giá lại",
      exact: true,
    })
    .click();
  await expect.poll(() => requests.length).toBe(3);
  await expect(
    card.getByRole("button", { name: "Lưu outfit", exact: true }).first(),
  ).toBeEnabled();
  const swap = parseInput(requests[2]);
  expect(swap.choices.replacement.itemId).toBe(top);
  await expect(
    page.getByRole("button", { name: "AI phối đồ cho tôi", exact: true }),
  ).toBeEnabled();
  await card
    .getByRole("button", { name: "Lưu outfit", exact: true })
    .first()
    .click();
  await expect(
    card.getByRole("button", { name: "Đã lưu", exact: true }),
  ).toBeVisible();
  const saved = (await table(page, "outfits"))[0];
  expect(saved.clothingIds).not.toContain(await actualId(page, top));
  expect(saved.clothingIds).toContain(
    await actualId(page, data.choices.anchorId),
  );
  expect(saved.ai.silhouetteBalance).toBeTruthy();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: "test-results/ai-stylist-desktop.png",
    fullPage: true,
  });
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: "test-results/ai-stylist-mobile.png",
    fullPage: true,
  });
  await page.goto("/#/settings");
  const downloading = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Xuất backup ZIP", exact: true })
    .click();
  const downloaded = await downloading,
    zip = await JSZip.loadAsync(await readFile((await downloaded.path())!)),
    manifest = await zip.file("manifest.json")!.async("string");
  expect(manifest).not.toContain(CANARY);
  expect(JSON.parse(manifest).feedback).toHaveLength(1);
  expect(JSON.parse(manifest).outfits[0].ai).toBeTruthy();
  await page.reload();
  await page.goto("/#/favorites");
  await expect(page.locator(".outfit-card")).toHaveCount(1);
});
test("quota and invalid IDs show Vietnamese errors and explicit offline fallback never sends images", async ({
  page,
}) => {
  let calls = 0;
  await page.route(api, async (route) => {
    calls++;
    if (calls === 1)
      await route.fulfill({
        status: 429,
        json: { error: { message: CANARY } },
      });
    else
      await route.fulfill({
        json: envelope({
          outfits: [look(["invented", "other", "fake"])],
          explanation: "",
        }),
      });
  });
  await enable(page);
  for (const [name, cat] of [
    ["ao-trang", "Áo"],
    ["quan-den", "Quần"],
    ["giay", "Giày dép"],
  ])
    await upload(page, name!, cat!);
  await page.goto("/#/style");
  await page.getByRole("button", { name: "AI Stylist", exact: true }).click();
  await page
    .getByRole("button", { name: "AI phối đồ cho tôi", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText("quota");
  expect(await page.getByRole("alert").innerText()).not.toContain(CANARY);
  await page
    .getByRole("button", { name: "Dùng Phối nhanh — Offline", exact: true })
    .click();
  await expect(page.locator(".outfit-card")).toHaveCount(1);
  expect(calls).toBe(1);
  await page.getByRole("button", { name: "AI Stylist", exact: true }).click();
  await page
    .getByRole("button", { name: "AI phối đồ cho tôi", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText("ID không tồn tại");
  await expect(page.locator(".outfit-card")).toHaveCount(0);
  expect(await table(page, "outfits")).toHaveLength(0);
});
test("batch analysis is limited to five, progress is visible, cancellation stops later items", async ({
  page,
}) => {
  let calls = 0,
    finish = false;
  await page.route(api, async (route) => {
    calls++;
    if (finish || calls === 1)
      await route.fulfill({ json: envelope(analysis) });
    else {
      await new Promise((resolve) => setTimeout(resolve, 700));
      await route.fulfill({ json: envelope(analysis) }).catch(() => {});
    }
  });
  await enable(page);
  await page.getByRole("button", { name: "Thêm quần áo", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog
    .locator("input[type=file]")
    .first()
    .setInputFiles(
      ["ao-trang", "ao-linen", "ao-xanh", "quan-den", "quan-be", "giay"].map(
        (name) => path.join(process.cwd(), "tests/fixtures", name + ".jpg"),
      ),
    );
  await expect(dialog.locator(".draft-strip button")).toHaveCount(6);
  await dialog.getByLabel("Tôi đã kiểm tra vùng ảnh", { exact: false }).check();
  await dialog
    .getByRole("button", { name: "Phân tích batch (tối đa 5)", exact: true })
    .click();
  await expect(dialog.getByRole("status")).toContainText("/5");
  await expect.poll(() => calls).toBe(2);
  await dialog
    .getByRole("button", { name: "Hủy phân tích", exact: true })
    .click();
  await expect(dialog.getByRole("alert")).toContainText("hủy");
  await page.waitForTimeout(800);
  expect(calls).toBe(2);
  finish = true;
  calls = 0;
  await dialog.getByLabel("Phân tích lại, bỏ qua cache").check();
  await dialog
    .getByRole("button", { name: "Phân tích batch (tối đa 5)", exact: true })
    .click();
  await expect(
    dialog.getByRole("button", { name: "Hủy phân tích", exact: true }),
  ).not.toBeVisible();
  await expect.poll(() => calls).toBe(5);
  expect(await table(page, "clothes")).toHaveLength(0);
});
test("production assets contain no session secret and no embedded Google API key", async () => {
  for (const file of await readdir("dist/assets")) {
    if (!file.endsWith(".js")) continue;
    const text = await readFile(path.join("dist/assets", file), "utf8");
    expect(text).not.toContain(CANARY);
    expect(text).not.toMatch(/AIza[0-9A-Za-z_-]{35}/);
    expect(text).not.toContain("SERVER-SECRET-CANARY");
  }
});
test("100-item external sample: offline quality gate and AI sends 100 text profiles and zero images", async ({
  page,
}, testInfo) => {
  test.skip(
    !process.env.WARDROBE_BACKUP_PATH,
    "External sample is mounted read-only when available.",
  );
  let captured: any;
  let clickAt = 0,
    prepareMs = 0;
  await page.route(api, async (route) => {
    captured = route.request().postDataJSON();
    prepareMs = Date.now() - clickAt;
    const response = responseFor(captured);
    response.outfits[0].missingItems = ["Túi tote đen 081"];
    await route.fulfill({ json: envelope(response) });
  });
  await enable(page);
  await page
    .locator("input[type=file]")
    .setInputFiles(process.env.WARDROBE_BACKUP_PATH!);
  await expect(
    page.getByRole("heading", { name: "Backup hợp lệ, sẵn sàng khôi phục" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Khôi phục dữ liệu", exact: true })
    .click();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Đã khôi phục dữ liệu thành công." }),
  ).toBeVisible();
  expect(await table(page, "clothes")).toHaveLength(100);
  await page.goto("/#/style");
  await page
    .getByRole("button", { name: "Phối nhanh — Offline", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Gợi ý phối đồ", exact: true })
    .click();
  await expect(page.locator(".outfit-card").first()).toBeVisible();
  const offlineCount = await page.locator(".outfit-card").count();
  expect(offlineCount).toBeLessThanOrEqual(5);
  await page.getByRole("button", { name: "AI Stylist", exact: true }).click();
  clickAt = Date.now();
  await page
    .getByRole("button", { name: "AI phối đồ cho tôi", exact: true })
    .click();
  await expect(page.locator(".outfit-card")).toHaveCount(1);
  await expect(page.locator(".owned-suggestions")).toContainText(
    "Túi tote đen 081",
  );
  await expect(page.locator(".outfit-card")).not.toContainText(
    "Các món này chưa có trong tủ",
  );
  const data = parseInput(captured),
    images = captured.contents[0].parts.filter((part: any) => part.inlineData);
  expect(data.wardrobe).toHaveLength(100);
  expect(images).toHaveLength(0);
  expect(new Set(data.wardrobe.map((c: any) => c.category)).size).toBe(8);
  expect(data.wardrobe.some((c: any) => c.name === "Túi tote đen 081")).toBe(
    true,
  );
  const diagnostics = await page.locator(".stylist-diagnostics").innerText();
  await writeFile(
    "/app/test-results/phase51-metrics.json",
    JSON.stringify(
      {
        owned: 100,
        candidates: data.wardrobe.length,
        images: images.length,
        payloadBytes: Buffer.byteLength(JSON.stringify(captured)),
        promptBytes: Buffer.byteLength(captured.contents[0].parts[0].text),
        estimatedTextTokens: Math.ceil(
          Buffer.byteLength(captured.contents[0].parts[0].text) / 2,
        ),
        prepareMs,
        offlineCount,
        diagnostics,
      },
      null,
      2,
    ),
  );
  await testInfo.attach("sample-ai-bounds.json", {
    body: JSON.stringify({
      owned: 100,
      offlineCount,
      candidateCount: images.length,
      categories: 8,
      maxThumbnail: 0,
      mockedGemini: true,
    }),
    contentType: "application/json",
  });
});
test("profile recommendation cache is visible and regenerate bypasses it; advanced is bounded and preserves text on image failure", async ({
  page,
}) => {
  let textCalls = 0,
    imageCalls = 0,
    failImages = false;
  await page.route(api, async (route) => {
    const body = route.request().postDataJSON(),
      images = body.contents[0].parts.filter((p: any) => p.inlineData),
      data = parseInput(body);
    if (images.length) {
      imageCalls++;
      expect(images.length).toBeLessThanOrEqual(6);
      if (failImages) {
        await route.fulfill({ status: 503, json: { error: "unavailable" } });
        return;
      }
      await route.fulfill({
        json: envelope({
          ...refinementFor(data),
        }),
      });
    } else {
      textCalls++;
      await route.fulfill({ json: envelope(responseFor(body)) });
    }
  });
  await enable(page);
  for (const [name, cat] of [
    ["ao-trang", "Áo"],
    ["quan-den", "Quần"],
    ["giay", "Giày dép"],
  ])
    await upload(page, name!, cat!);
  await page.goto("/#/style");
  await expect(
    page.getByText("Chỉ gửi hồ sơ, không gửi ảnh/base64", { exact: false }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "AI phối đồ cho tôi", exact: true })
    .click();
  await expect(page.locator(".outfit-card")).toHaveCount(1);
  expect(textCalls).toBe(1);
  expect(imageCalls).toBe(0);
  await page
    .getByRole("button", { name: "AI phối đồ cho tôi", exact: true })
    .click();
  await expect(page.locator(".stylist-diagnostics")).toContainText(
    "Kết quả từ cache",
  );
  expect(textCalls).toBe(1);
  await page
    .getByRole("button", { name: "Yêu cầu AI phối lại", exact: true })
    .click();
  await expect.poll(() => textCalls).toBe(2);
  const wrapper = page.locator(".refinable-outfit");
  await wrapper
    .getByRole("button", { name: "Phân tích nâng cao", exact: true })
    .click();
  await expect(
    wrapper.getByRole("button", { name: "AI hoàn thiện outfit", exact: true }),
  ).toBeDisabled();
  expect(imageCalls).toBe(0);
  await wrapper.getByLabel("Tôi đồng ý gửi các ảnh", { exact: false }).check();
  await wrapper
    .getByRole("button", { name: "AI hoàn thiện outfit", exact: true })
    .click();
  await expect(
    wrapper.getByText("Đã kiểm tra hình ảnh", { exact: true }),
  ).toBeVisible();
  expect(textCalls).toBe(2);
  expect(imageCalls).toBe(1);
  failImages = true;
  await wrapper
    .getByRole("button", { name: "Phân tích lại", exact: true })
    .click();
  await wrapper.getByLabel("Tôi đồng ý gửi các ảnh", { exact: false }).check();
  await wrapper
    .getByRole("button", { name: "AI hoàn thiện outfit", exact: true })
    .click();
  await expect(wrapper.getByRole("alert")).toContainText("Bản gốc");
  await wrapper.getByRole("button", { name: "Bản gốc", exact: true }).click();
  await expect(
    wrapper.getByText("Phối từ hồ sơ · không gửi ảnh", { exact: true }),
  ).toBeVisible();
  await expect(page.locator(".outfit-card")).toHaveCount(1);
  expect(imageCalls).toBe(2);
  expect(textCalls).toBe(2);
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
});
test("wardrobe analysis checkpoints survive pause/reload, preserve manual fields, and stop on Retry-After quota", async ({
  page,
}) => {
  let calls = 0,
    quota = false;
  await page.route(api, async (route) => {
    calls++;
    if (quota) {
      await route.fulfill({
        status: 429,
        headers: { "Retry-After": "2" },
        json: { error: { details: [{ quotaId: "RequestsPerDay" }] } },
      });
      return;
    }
    if (calls === 2) await new Promise((resolve) => setTimeout(resolve, 800));
    await route.fulfill({ json: envelope(analysis) }).catch(() => {});
  });
  await enable(page);
  for (const [name, cat] of [
    ["ao-trang", "Áo"],
    ["quan-den", "Quần"],
    ["giay", "Giày dép"],
  ])
    await upload(page, name!, cat!);
  await page.goto("/#/settings");
  const panel = page.locator(".wardrobe-analysis");
  await panel
    .getByLabel("Tôi đồng ý gửi lần lượt ảnh", { exact: false })
    .check();
  await panel
    .getByRole("button", {
      name: "Phân tích toàn bộ món chưa có hồ sơ hợp lệ",
      exact: true,
    })
    .click();
  await expect.poll(() => calls).toBe(2);
  await panel
    .getByRole("button", { name: "Tạm dừng phân tích", exact: true })
    .click();
  await expect(panel.getByRole("status")).toContainText("Đã tạm dừng");
  expect(
    (await table(page, "analysisJobs"))[0].tasks.filter(
      (t: any) => t.state === "done",
    ),
  ).toHaveLength(1);
  await page.reload();
  await expect(panel.getByRole("status")).toContainText("1/3");
  await enable(page);
  await panel
    .getByLabel("Tôi đồng ý gửi lần lượt ảnh", { exact: false })
    .check();
  await panel
    .getByRole("button", { name: "Tiếp tục từ checkpoint", exact: true })
    .click();
  await expect(panel.getByRole("status")).toContainText("3/3");
  await expect(panel.getByRole("status")).toContainText("Hoàn tất");
  const clothes = await table(page, "clothes");
  expect(clothes.map((c) => c.name)).toEqual(
    expect.arrayContaining(["ao-trang", "quan-den", "giay"]),
  );
  expect(clothes.every((c) => c.profile.status === "ready")).toBe(true);
  // Change an image through the real editor to invalidate its profile, then stop on quota.
  await page.goto("/#/wardrobe");
  await page.getByRole("button", { name: "Xem ao-trang", exact: true }).click();
  await page
    .getByRole("dialog")
    .locator("input[type=file]")
    .first()
    .setInputFiles(path.join(process.cwd(), "tests/fixtures/ao-linen.jpg"));
  await page.getByRole("button", { name: "Lưu thay đổi", exact: true }).click();
  quota = true;
  await page.goto("/#/settings");
  await panel
    .getByLabel("Tôi đồng ý gửi lần lượt ảnh", { exact: false })
    .check();
  await panel
    .getByRole("button", {
      name: "Phân tích toàn bộ món chưa có hồ sơ hợp lệ",
      exact: true,
    })
    .click();
  await expect(panel.getByRole("status")).toContainText("quota");
  await expect(
    panel.getByRole("button", { name: "Tiếp tục từ checkpoint", exact: true }),
  ).toBeDisabled();
  const before = calls;
  await page.waitForTimeout(500);
  expect(calls).toBe(before);
  await expect(panel.locator(".analysis-errors")).toContainText("quota");
});

test("unified two-tab flow refines only one outfit with its snapshot, compares versions, caches and saves/restores the chosen versions", async ({
  page,
}) => {
  const textRequests: any[] = [],
    imageRequests: any[] = [];
  await page.route(api, async (route) => {
    const body = route.request().postDataJSON(),
      data = parseInput(body);
    const photos = body.contents[0].parts.filter((p: any) => p.inlineData);
    if (!photos.length) {
      textRequests.push(body);
      const first = responseFor(body),
        tops = data.wardrobe.filter((p: any) => p.category === "Áo");
      first.outfits[0].title = "Bộ đầu tiên";
      first.outfits.push({
        ...first.outfits[0],
        title: "Bộ thứ hai",
        itemIds: first.outfits[0].itemIds.map((id: string) =>
          id === tops[0].id ? tops[1].id : id,
        ),
      });
      await route.fulfill({ json: envelope(first) });
    } else {
      imageRequests.push(body);
      expect(photos.length).toBeLessThanOrEqual(6);
      expect(data.context.request).toBe("Đi làm, giữ phong cách ban đầu");
      expect(data.context.weather).toBe("28°C nắng");
      const bag = data.alternatives.find((p: any) => p.category === "Túi xách");
      await new Promise((resolve) => setTimeout(resolve, 250));
      await route.fulfill({
        json: envelope(refinementFor(data, [...data.originalItemIds, bag.id])),
      });
    }
  });
  await enable(page);
  await upload(page, "ao-trang", "Áo");
  const dialog = await upload(page, "ao-linen", "Áo", false);
  await dialog.getByLabel("Màu chủ đạo", { exact: true }).fill("#ff0000");
  await dialog
    .getByRole("button", { name: "Lưu vào tủ đồ", exact: true })
    .click();
  for (const [name, category] of [
    ["quan-den", "Quần"],
    ["giay", "Giày dép"],
    ["ao-xanh", "Túi xách"],
  ])
    await upload(page, name!, category!);
  await page.goto("/#/style");
  await expect(
    page.locator(".segment-tabs").first().getByRole("button"),
  ).toHaveCount(2);
  await expect(
    page.getByRole("button", { name: "AI Stylist nâng cao", exact: true }),
  ).toHaveCount(0);
  await page
    .getByLabel("Bạn muốn mặc như thế nào?", { exact: true })
    .fill("Đi làm, giữ phong cách ban đầu");
  await page
    .getByLabel("Thời tiết nhập thủ công", { exact: true })
    .fill("28°C nắng");
  await page
    .getByRole("combobox", { name: "Món đồ chủ đạo", exact: true })
    .selectOption({ label: "quan-den" });
  await page
    .getByRole("button", { name: "AI phối đồ cho tôi", exact: true })
    .click();
  await expect(page.locator(".refinable-outfit")).toHaveCount(2);
  await page
    .getByLabel("Bạn muốn mặc như thế nào?", { exact: true })
    .fill("Form mới: đi biển");
  const first = page.locator(".refinable-outfit").first(),
    other = page.locator(".refinable-outfit").nth(1);
  const otherText = await other.innerText();
  await first
    .getByRole("button", { name: "Phân tích nâng cao", exact: true })
    .click();
  await expect(first.locator(".refinement-images img")).toHaveCount(3);
  expect(imageRequests).toHaveLength(0);
  await expect(
    first.getByRole("button", { name: "AI hoàn thiện outfit", exact: true }),
  ).toBeDisabled();
  await first.getByLabel("Tôi đồng ý gửi các ảnh", { exact: false }).check();
  await first
    .getByRole("button", { name: "AI hoàn thiện outfit", exact: true })
    .evaluate((button: HTMLButtonElement) => {
      button.click();
      button.click();
    });
  await expect(
    other.getByRole("button", { name: "Phân tích nâng cao", exact: true }),
  ).toBeEnabled();
  await expect(
    first.getByRole("button", { name: "Nâng cao", exact: true }),
  ).toBeVisible();
  expect(imageRequests).toHaveLength(1);
  expect(textRequests).toHaveLength(1);
  expect(await other.innerText()).toBe(otherText);
  await expect(first.locator(".refinement-comparison")).toContainText(
    "Chỉ đánh giá từ hồ sơ: ao-xanh",
  );
  await first.getByRole("button", { name: "Bản gốc", exact: true }).click();
  await expect(
    first.getByText("Phối từ hồ sơ · không gửi ảnh", { exact: true }),
  ).toBeVisible();
  await expect(first.locator(".collage-piece")).toHaveCount(3);
  await first.getByRole("button", { name: "Nâng cao", exact: true }).click();
  await expect(first.locator(".collage-piece")).toHaveCount(4);
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await page.screenshot({
    path: "test-results/unified-ai-mobile.png",
    fullPage: true,
  });
  // Same original recommendation from cache has a new UI id, but the refinement fingerprint is stable.
  await page
    .getByLabel("Bạn muốn mặc như thế nào?", { exact: true })
    .fill("Đi làm, giữ phong cách ban đầu");
  await page
    .getByRole("button", { name: "AI phối đồ cho tôi", exact: true })
    .click();
  await expect(
    first.getByRole("button", { name: "Phân tích nâng cao", exact: true }),
  ).toBeVisible();
  await first
    .getByRole("button", { name: "Phân tích nâng cao", exact: true })
    .click();
  await first.getByLabel("Tôi đồng ý gửi các ảnh", { exact: false }).check();
  await first
    .getByRole("button", { name: "AI hoàn thiện outfit", exact: true })
    .click();
  await expect(
    first.getByText("Kết quả nâng cao từ cache — không gọi API.", {
      exact: true,
    }),
  ).toBeVisible();
  expect(imageRequests).toHaveLength(1);
  expect(textRequests).toHaveLength(1);
  await first
    .getByRole("button", { name: "Phân tích lại", exact: true })
    .click();
  await first.getByLabel("Tôi đồng ý gửi các ảnh", { exact: false }).check();
  await first
    .getByRole("button", { name: "AI hoàn thiện outfit", exact: true })
    .click();
  await expect.poll(() => imageRequests.length).toBe(2);
  await expect(
    first.getByRole("button", { name: "Phân tích lại", exact: true }),
  ).toBeEnabled();
  await first.getByRole("button", { name: "Bản gốc", exact: true }).click();
  await first
    .getByRole("button", { name: "Lưu outfit", exact: true })
    .first()
    .click();
  await expect.poll(async () => (await table(page, "outfits")).length).toBe(1);
  await first.getByRole("button", { name: "Nâng cao", exact: true }).click();
  await first
    .getByRole("button", { name: "Lưu outfit", exact: true })
    .first()
    .click();
  await expect.poll(async () => (await table(page, "outfits")).length).toBe(2);
  const saved = await table(page, "outfits");
  expect(saved.find((o) => o.ai.refinement).clothingIds).toHaveLength(4);
  expect(saved.find((o) => !o.ai.refinement).clothingIds).toHaveLength(3);
  await page.goto("/#/settings");
  const downloading = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Xuất backup ZIP", exact: true })
    .click();
  const filePath = (await (await downloading).path())!;
  const zip = await JSZip.loadAsync(await readFile(filePath));
  const manifest = JSON.parse(await zip.file("manifest.json")!.async("string"));
  expect(
    manifest.outfits.find((o: any) => o.ai.refinement).ai.requestContext
      .request,
  ).toContain("Đi làm");
  expect(JSON.stringify(manifest)).not.toContain(CANARY);
  await page.locator("input[type=file]").setInputFiles(filePath);
  await expect(
    page.getByRole("heading", { name: "Backup hợp lệ, sẵn sàng khôi phục" }),
  ).toBeVisible();
  await page
    .getByRole("combobox", { name: "Cách khôi phục", exact: true })
    .selectOption("replace");
  await page
    .getByRole("button", { name: "Khôi phục dữ liệu", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Thay thế dữ liệu", exact: true })
    .click();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Đã khôi phục dữ liệu thành công." }),
  ).toBeVisible();
  await page.reload();
  await page.goto("/#/favorites");
  await expect(page.locator(".outfit-card")).toHaveCount(2);
  expect(
    (await table(page, "outfits")).find((o) => o.ai.refinement).ai.refinement
      .addedItemIds,
  ).toHaveLength(1);
  expect(textRequests).toHaveLength(1);
  expect(imageRequests).toHaveLength(2);
  await expect(
    page
      .locator(".refinable-outfit")
      .first()
      .getByRole("button", { name: "Phân tích nâng cao", exact: true }),
  ).toBeDisabled();
});

test("per-outfit timeout, cancel, network and quota preserve originals; late response cannot replace a regenerated list", async ({
  page,
}) => {
  let textCalls = 0,
    imageCalls = 0,
    responseMode = "timeout";
  const pending: { route: any; data: any }[] = [];
  await page.route(api, async (route) => {
    const body = route.request().postDataJSON(),
      data = parseInput(body);
    if (!body.contents[0].parts.some((p: any) => p.inlineData)) {
      textCalls++;
      await route.fulfill({ json: envelope(responseFor(body)) });
      return;
    }
    imageCalls++;
    if (responseMode === "quota")
      await route.fulfill({
        status: 429,
        headers: { "Retry-After": "60" },
        json: { error: {} },
      });
    else if (responseMode === "network") await route.abort("failed");
    else pending.push({ route, data });
  });
  await enable(page);
  await page
    .getByText("Thời gian chờ AI (thử nghiệm, không tự retry)", { exact: true })
    .click();
  await page.getByLabel("Timeout ảnh (giây)", { exact: true }).fill("10");
  for (const [name, category] of [
    ["ao-trang", "Áo"],
    ["quan-den", "Quần"],
    ["giay", "Giày dép"],
  ])
    await upload(page, name!, category!);
  await page.goto("/#/style");
  await page
    .getByRole("button", { name: "AI phối đồ cho tôi", exact: true })
    .click();
  const wrapper = page.locator(".refinable-outfit");
  async function start() {
    await wrapper
      .getByRole("button", { name: "Phân tích nâng cao", exact: true })
      .click();
    await wrapper
      .getByLabel("Tôi đồng ý gửi các ảnh", { exact: false })
      .check();
    await wrapper
      .getByRole("button", { name: "AI hoàn thiện outfit", exact: true })
      .click();
  }
  await start();
  await expect(wrapper.getByRole("alert")).toContainText("quá lâu", {
    timeout: 15000,
  });
  await expect(
    wrapper.getByText("Phối từ hồ sơ · không gửi ảnh", { exact: true }),
  ).toBeVisible();
  responseMode = "cancel";
  await start();
  await expect.poll(() => imageCalls).toBe(2);
  await wrapper
    .getByRole("button", { name: "Hủy phân tích nâng cao", exact: true })
    .click();
  await expect(wrapper.getByRole("alert")).toContainText("Đã hủy");
  for (const mode of ["network", "quota"]) {
    responseMode = mode;
    await start();
    await expect(wrapper.getByRole("alert")).toContainText(
      mode === "quota" ? "quota" : "Không kết nối",
    );
    await expect(wrapper.locator(".outfit-card")).toHaveCount(1);
  }
  expect(textCalls).toBe(1);
  expect(
    (await table(page, "recommendationCache")).some((r) => r.refinement),
  ).toBe(false);
  responseMode = "late";
  await start();
  await expect.poll(() => imageCalls).toBe(5);
  await page
    .getByRole("button", { name: "Yêu cầu AI phối lại", exact: true })
    .click();
  await expect.poll(() => textCalls).toBe(2);
  for (const p of pending)
    await p.route
      .fulfill({ json: envelope(refinementFor(p.data)) })
      .catch(() => {});
  await page.waitForTimeout(200);
  await expect(
    wrapper.getByText("Phối từ hồ sơ · không gửi ảnh", { exact: true }),
  ).toBeVisible();
  await expect(
    wrapper.getByRole("button", { name: "Nâng cao", exact: true }),
  ).toHaveCount(0);
  expect(
    (await table(page, "recommendationCache")).some((r) => r.refinement),
  ).toBe(false);
});

test("smart refinement dialog: five goals, custom validation, goal-keyed cache, no open/change requests and stale goal isolation", async ({
  page,
}) => {
  let textCalls = 0,
    imageCalls = 0,
    invalidKeep = false,
    holdNext = false;
  const pending: any[] = [];
  const seen: any[] = [];
  await page.route(api, async (route) => {
    const body = route.request().postDataJSON(),
      data = parseInput(body);
    if (!body.contents[0].parts.some((p: any) => p.inlineData)) {
      textCalls++;
      await route.fulfill({ json: envelope(responseFor(body)) });
      return;
    }
    imageCalls++;
    seen.push(data);
    if (holdNext) {
      holdNext = false;
      pending.push({ route, data });
      return;
    }
    const bag = data.alternatives.find((p: any) => p.category === "Túi xách");
    const next = invalidKeep
      ? [...data.originalItemIds, bag.id]
      : data.originalItemIds;
    await route.fulfill({ json: envelope(refinementFor(data, next)) });
  });
  await enable(page);
  for (const [name, category] of [
    ["ao-trang", "Áo"],
    ["quan-den", "Quần"],
    ["giay", "Giày dép"],
    ["ao-xanh", "Túi xách"],
  ])
    await upload(page, name!, category!);
  await page.goto("/#/style");
  await page
    .getByRole("button", { name: "AI phối đồ cho tôi", exact: true })
    .click();
  const wrapper = page.locator(".refinable-outfit");
  await wrapper
    .getByRole("button", { name: "Phân tích nâng cao", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "AI hoàn thiện outfit",
    exact: true,
  });
  await expect(dialog.getByRole("radio")).toHaveCount(5);
  await expect(
    dialog.getByRole("radio", {
      name: "Thời trang và có gu hơn",
      exact: false,
    }),
  ).toBeChecked();
  await expect(
    dialog.getByLabel("Giữ nguyên món chủ đạo", { exact: true }),
  ).toBeChecked();
  await dialog
    .getByRole("radio", { name: "Theo yêu cầu riêng", exact: false })
    .check();
  await dialog.getByLabel("Tôi đồng ý gửi các ảnh", { exact: false }).check();
  await expect(
    dialog.getByRole("button", { name: "AI hoàn thiện outfit", exact: true }),
  ).toBeDisabled();
  await dialog
    .getByLabel("Yêu cầu bổ sung", { exact: true })
    .fill("Không muốn sơ vin");
  expect(imageCalls).toBe(0);
  expect(textCalls).toBe(1);
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    expect(
      await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await dialog.evaluate((el) => (el.scrollTop = 0));
  await page.screenshot({
    path: "test-results/smart-refinement-dialog-mobile.png",
    fullPage: false,
  });
  await dialog
    .getByRole("button", { name: "AI hoàn thiện outfit", exact: true })
    .click();
  await expect(
    wrapper.getByText("Giữ nguyên trang phục", { exact: true }),
  ).toBeVisible();
  await expect(wrapper.locator(".styling-action")).toHaveCount(1);
  await expect(wrapper).not.toContainText("Bổ sung: Không có");
  expect(seen[0].refinement.customRequest).toBe("Không muốn sơ vin");
  expect(seen[0].refinement.goal).toBe("custom");
  await wrapper
    .getByRole("button", { name: "Phân tích lại", exact: true })
    .click();
  await expect(
    dialog.getByRole("radio", { name: "Theo yêu cầu riêng", exact: false }),
  ).toBeChecked();
  await dialog
    .getByRole("radio", { name: "Giữ nguyên trang phục", exact: false })
    .check();
  await dialog.getByLabel("Tôi đồng ý gửi các ảnh", { exact: false }).check();
  await dialog
    .getByRole("button", { name: "AI hoàn thiện outfit", exact: true })
    .click();
  await expect(wrapper.locator(".refinement-goal-label")).toHaveText(
    "Giữ nguyên trang phục",
  );
  expect(imageCalls).toBe(2);
  await wrapper
    .getByRole("button", { name: "Phân tích lại", exact: true })
    .click();
  await dialog
    .getByRole("radio", { name: "Theo yêu cầu riêng", exact: false })
    .check();
  await dialog
    .getByLabel("Bỏ qua cache, yêu cầu AI phân tích lại", { exact: true })
    .uncheck();
  await dialog.getByLabel("Tôi đồng ý gửi các ảnh", { exact: false }).check();
  await dialog
    .getByRole("button", { name: "AI hoàn thiện outfit", exact: true })
    .click();
  await expect(
    wrapper.getByText("Kết quả nâng cao từ cache — không gọi API.", {
      exact: true,
    }),
  ).toBeVisible();
  expect(imageCalls).toBe(2);
  invalidKeep = true;
  await wrapper
    .getByRole("button", { name: "Phân tích lại", exact: true })
    .click();
  await dialog
    .getByRole("radio", { name: "Giữ nguyên trang phục", exact: false })
    .check();
  await dialog.getByLabel("Tôi đồng ý gửi các ảnh", { exact: false }).check();
  await dialog
    .getByRole("button", { name: "AI hoàn thiện outfit", exact: true })
    .click();
  await expect(wrapper.getByRole("alert")).toContainText("không được thêm");
  await wrapper.getByRole("button", { name: "Bản gốc", exact: true }).click();
  await expect(wrapper.locator(".collage-piece")).toHaveCount(3);
  expect(imageCalls).toBe(3);
  expect(textCalls).toBe(1);
  invalidKeep = false;
  holdNext = true;
  await wrapper
    .getByRole("button", { name: "Phân tích lại", exact: true })
    .click();
  await dialog
    .getByRole("radio", { name: "Phá cách, cá tính hơn", exact: false })
    .check();
  await dialog.getByLabel("Tôi đồng ý gửi các ảnh", { exact: false }).check();
  await dialog
    .getByRole("button", { name: "AI hoàn thiện outfit", exact: true })
    .click();
  await expect.poll(() => imageCalls).toBe(4);
  await wrapper
    .getByRole("button", { name: "Hủy phân tích nâng cao", exact: true })
    .click();
  await wrapper
    .getByRole("button", { name: "Phân tích lại", exact: true })
    .click();
  await dialog
    .getByRole("radio", { name: "Theo yêu cầu riêng", exact: false })
    .check();
  await dialog
    .getByLabel("Yêu cầu bổ sung", { exact: true })
    .fill("Thanh lịch hơn, không sơ vin");
  await dialog.getByLabel("Tôi đồng ý gửi các ảnh", { exact: false }).check();
  await dialog
    .getByRole("button", { name: "AI hoàn thiện outfit", exact: true })
    .click();
  await expect(wrapper.locator(".refinement-goal-label")).toHaveText(
    "Theo yêu cầu riêng",
  );
  for (const p of pending)
    await p.route
      .fulfill({ json: envelope(refinementFor(p.data)) })
      .catch(() => {});
  await page.waitForTimeout(200);
  await expect(wrapper.locator(".refinement-goal-label")).toHaveText(
    "Theo yêu cầu riêng",
  );
  expect(
    (await table(page, "recommendationCache")).some(
      (c) => c.refinement?.refinementGoal === "creative",
    ),
  ).toBe(false);
  expect(imageCalls).toBe(5);
  expect(textCalls).toBe(1);
});

test("real 011/035/080/081 outfit: five mocked goals, real photos, owned accessories, structured actions and measured bounds", async ({
  page,
}, testInfo) => {
  test.skip(
    !process.env.WARDROBE_BACKUP_PATH,
    "External demo ZIP is mounted read-only.",
  );
  let textCalls = 0;
  const metrics: any[] = [];
  await page.route(api, async (route) => {
    const body = route.request().postDataJSON(),
      data = parseInput(body),
      images = body.contents[0].parts.filter((p: any) => p.inlineData);
    if (!images.length) {
      textCalls++;
      const ids = ["011", "035", "080", "081"].map(
        (suffix) => data.wardrobe.find((p: any) => p.name.endsWith(suffix)).id,
      );
      await route.fulfill({
        json: envelope({
          outfits: [
            { ...look(ids), anchorItemId: data.choices.anchorId ?? null },
          ],
          explanation: "Outfit mẫu từ hồ sơ",
        }),
      });
      return;
    }
    const goal = data.refinement.goal;
    const accessory = data.alternatives.find(
      (p: any) => p.category === "Phụ kiện",
    );
    const bag = data.alternatives.find((p: any) => p.category === "Túi xách");
    const oldBag = data.wardrobe.find((p: any) => p.category === "Túi xách");
    let next = [...data.originalItemIds];
    if (goal === "accessories" || goal === "fashion") next.push(accessory.id);
    if (goal === "creative")
      next = next.map((id) => (id === oldBag.id ? bag.id : id));
    const result = refinementFor(data, next),
      top = data.wardrobe.find((p: any) => p.category === "Áo"),
      shoe = data.wardrobe.find((p: any) => p.category === "Giày dép");
    result.stylingActions = [
      {
        type: "untucked",
        itemIds: [top.id],
        title: "Điều chỉnh vạt áo",
        instruction:
          "Thả vạt áo tự nhiên, dàn phẳng phần gấu trước gương để kiểm tra tỷ lệ.",
        reason: "Giữ tinh thần thoải mái của áo thun và jeans.",
        condition: "Nếu độ dài áo không che hết phần túi quần.",
        priority: 1,
        alternativeGroup: null,
      },
      {
        type: "footwear_styling",
        itemIds: [shoe.id],
        title: "Giữ điểm sáng ở giày",
        instruction: "Buộc dây gọn và để thân giày trắng lộ rõ dưới gấu quần.",
        reason: "Giữ điểm sáng ở phần dưới outfit.",
        condition: "Gấu quần không quá dài; kiểm tra khi đi lại.",
        priority: 2,
        alternativeGroup: null,
      },
    ];
    if (goal === "creative")
      result.replacements = [
        {
          fromId: oldBag.id,
          toId: bag.id,
          reason: "Thử điểm nhấn màu có chủ đích, vẫn giữ áo/jeans/giày gốc.",
        },
      ];
    result.optionalAccessories =
      goal === "keep"
        ? []
        : [
            {
              itemId: data.alternatives.find(
                (p: any) => p.category === "Phụ kiện" && p.id !== accessory.id,
              ).id,
              reason: "Lựa chọn tùy nhu cầu, chưa thêm vào outfit.",
            },
          ];
    metrics.push({
      goal,
      originalItems: data.originalItemIds.length,
      refinedItems: next.length,
      stylingActions: result.stylingActions.length,
      added: result.addedItemIds.length,
      removed: result.removedItemIds.length,
      optionalAccessories: result.optionalAccessories.length,
      images: images.length,
      payloadBytes: Buffer.byteLength(JSON.stringify(body)),
      uniqueImages: new Set(
        body.contents[0].parts
          .filter((p: any) => p.text?.startsWith("ID: "))
          .map((p: any) => p.text),
      ).size,
      requestCount: 1,
      originalContextPreserved: !!data.context.request,
    });
    await route.fulfill({ json: envelope(result) });
  });
  await enable(page);
  await page
    .locator("input[type=file]")
    .setInputFiles(process.env.WARDROBE_BACKUP_PATH!);
  await expect(
    page.getByRole("heading", { name: "Backup hợp lệ, sẵn sàng khôi phục" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Khôi phục dữ liệu", exact: true })
    .click();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Đã khôi phục dữ liệu thành công." }),
  ).toBeVisible();
  await page.goto("/#/style");
  await page
    .getByRole("combobox", { name: "Món đồ chủ đạo", exact: true })
    .selectOption({ label: "Áo thun đen 011" });
  await page
    .getByLabel("Bạn muốn mặc như thế nào?", { exact: true })
    .fill("Thoải mái, có điểm nhấn cho cuối tuần");
  await page
    .getByRole("button", { name: "AI phối đồ cho tôi", exact: true })
    .click();
  const wrapper = page.locator(".refinable-outfit");
  await expect(wrapper.locator(".collage-piece")).toHaveCount(4);
  const goals = [
    ["keep", "Giữ nguyên trang phục"],
    ["accessories", "Hoàn thiện phụ kiện"],
    ["fashion", "Thời trang và có gu hơn"],
    ["creative", "Phá cách, cá tính hơn"],
    ["custom", "Theo yêu cầu riêng"],
  ];
  for (const [goal, label] of goals) {
    await wrapper
      .getByRole("button", {
        name: metrics.length ? "Phân tích lại" : "Phân tích nâng cao",
        exact: true,
      })
      .click();
    const dialog = page.getByRole("dialog", {
      name: "AI hoàn thiện outfit",
      exact: true,
    });
    await dialog.getByRole("radio", { name: label!, exact: false }).check();
    if (goal === "custom")
      await dialog
        .getByLabel("Yêu cầu bổ sung", { exact: true })
        .fill("Không muốn sơ vin, giữ phong cách thoải mái");
    await expect(dialog.locator(".refinement-images img")).toHaveCount(4);
    await dialog.getByLabel("Tôi đồng ý gửi các ảnh", { exact: false }).check();
    await dialog
      .getByRole("button", { name: "AI hoàn thiện outfit", exact: true })
      .click();
    await expect(wrapper.locator(".refinement-goal-label")).toHaveText(label!);
    await expect(wrapper.locator(".styling-action")).toHaveCount(2);
    if (goal === "keep" || goal === "custom")
      await expect(
        wrapper.getByText("Giữ nguyên trang phục", { exact: true }),
      ).toBeVisible();
    if (goal === "accessories" || goal === "fashion")
      await expect(wrapper.locator(".new-piece")).toHaveCount(1);
    if (goal !== "keep") {
      await expect(wrapper.locator(".optional-accessories")).toContainText(
        "chưa thêm",
      );
      await expect(wrapper.locator(".optional-piece img")).toHaveCount(1);
    }
    await wrapper.getByRole("button", { name: "Bản gốc", exact: true }).click();
    await expect(wrapper.locator(".collage-piece")).toHaveCount(4);
    await wrapper
      .getByRole("button", { name: "Nâng cao", exact: true })
      .click();
  }
  expect(textCalls).toBe(1);
  expect(metrics).toHaveLength(5);
  expect(
    metrics.every(
      (m) =>
        m.images === 4 && m.uniqueImages === 4 && m.originalContextPreserved,
    ),
  ).toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "test-results/smart-refinement-sample-mobile.png",
    fullPage: true,
  });
  await writeFile(
    "/app/test-results/phase53-goals-metrics.json",
    JSON.stringify(
      { mockedGemini: true, realBackup: true, textCalls, goals: metrics },
      null,
      2,
    ),
  );
  await testInfo.attach("phase53-goals-metrics.json", {
    body: JSON.stringify(metrics),
    contentType: "application/json",
  });
});

test("advanced refinement recovers from 503 only after a manual retry, honors Retry-After and keeps preferences and original", async ({
  page,
}) => {
  let textCalls = 0,
    imageCalls = 0;
  const attempts: any[] = [];
  await page.route(api, async (route) => {
    const body = route.request().postDataJSON(),
      data = parseInput(body);
    if (!body.contents[0].parts.some((p: any) => p.inlineData)) {
      textCalls++;
      await route.fulfill({ json: envelope(responseFor(body)) });
      return;
    }
    imageCalls++;
    attempts.push(data);
    if (imageCalls === 1) {
      await route.fulfill({
        status: 503,
        // Cross-origin clients can honor this header only when the server exposes it,
        // as our Worker does. A missing/unexposed header must not invent a deadline.
        headers: {
          "Retry-After": "2",
          "Access-Control-Expose-Headers": "Retry-After",
        },
        json: {
          error: {
            code: 503,
            status: "UNAVAILABLE",
            message:
              "This model is currently experiencing high demand. PRIVATE-CANARY",
          },
        },
      });
    } else await route.fulfill({ json: envelope(refinementFor(data)) });
  });
  await enable(page);
  for (const [name, category] of [
    ["ao-trang", "Áo"],
    ["quan-den", "Quần"],
    ["giay", "Giày dép"],
  ])
    await upload(page, name!, category!);
  await page.goto("/#/style");
  await page
    .getByRole("button", { name: "AI phối đồ cho tôi", exact: true })
    .click();
  const wrapper = page.locator(".refinable-outfit");
  await wrapper
    .getByRole("button", { name: "Phân tích nâng cao", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "AI hoàn thiện outfit",
    exact: true,
  });
  await dialog
    .getByRole("radio", { name: "Theo yêu cầu riêng", exact: false })
    .check();
  await dialog
    .getByLabel("Yêu cầu bổ sung", { exact: true })
    .fill("Không muốn sơ vin");
  await dialog.getByLabel("Giữ nguyên món chủ đạo", { exact: true }).uncheck();
  await dialog.getByLabel("Tôi đồng ý gửi các ảnh", { exact: false }).check();
  await dialog
    .getByRole("button", { name: "AI hoàn thiện outfit", exact: true })
    .evaluate((button: HTMLButtonElement) => {
      button.click();
      button.click();
    });
  await expect(wrapper.getByRole("alert")).toContainText("HTTP 503");
  await expect(wrapper.getByRole("alert")).not.toContainText("PRIVATE-CANARY");
  await expect(
    wrapper.getByRole("button", { name: /Thử lại sau/ }),
  ).toBeDisabled();
  await expect(wrapper.locator(".collage-piece")).toHaveCount(3);
  expect(
    (await table(page, "recommendationCache")).some((c) => c.refinement),
  ).toBe(false);
  // Deliberately wait past Retry-After to check that expiry never triggers an automatic API call.
  await page.waitForTimeout(2200);
  expect(imageCalls).toBe(1);
  expect(textCalls).toBe(1);
  const retry = wrapper.getByRole("button", {
    name: "Thử lại phân tích nâng cao",
    exact: true,
  });
  await expect(retry).toBeEnabled();
  await retry.click();
  await expect(
    dialog.getByRole("radio", { name: "Theo yêu cầu riêng", exact: false }),
  ).toBeChecked();
  await expect(
    dialog.getByLabel("Yêu cầu bổ sung", { exact: true }),
  ).toHaveValue("Không muốn sơ vin");
  await expect(
    dialog.getByLabel("Giữ nguyên món chủ đạo", { exact: true }),
  ).not.toBeChecked();
  await expect(
    dialog.getByLabel("Tôi đồng ý gửi các ảnh", { exact: false }),
  ).not.toBeChecked();
  await expect(
    dialog.getByRole("button", { name: "AI hoàn thiện outfit", exact: true }),
  ).toBeDisabled();
  expect(imageCalls).toBe(1);
  await dialog.getByLabel("Tôi đồng ý gửi các ảnh", { exact: false }).check();
  await dialog
    .getByRole("button", { name: "AI hoàn thiện outfit", exact: true })
    .click();
  await expect(wrapper.locator(".refinement-goal-label")).toHaveText(
    "Theo yêu cầu riêng",
  );
  await expect(wrapper.getByRole("alert")).toHaveCount(0);
  expect(attempts[1].refinement).toEqual(attempts[0].refinement);
  expect(attempts[1].context).toEqual(attempts[0].context);
  expect(imageCalls).toBe(2);
  expect(textCalls).toBe(1);
  await wrapper.getByRole("button", { name: "Bản gốc", exact: true }).click();
  await expect(
    wrapper.getByText("Phối từ hồ sơ · không gửi ảnh", { exact: true }),
  ).toBeVisible();
  await expect(wrapper.locator(".collage-piece")).toHaveCount(3);
});

test("refinement consolidates repeated optional and replacement suggestions from a 100-item wardrobe without another AI call, and survives save/reload", async ({
  page,
}) => {
  test.skip(
    !process.env.WARDROBE_BACKUP_PATH,
    "External demo ZIP is mounted read-only.",
  );
  let textCalls = 0,
    imageCalls = 0;
  await page.route(api, async (route) => {
    const body = route.request().postDataJSON(),
      data = parseInput(body);
    if (!body.contents[0].parts.some((p: any) => p.inlineData)) {
      textCalls++;
      const ids = ["011", "035", "080", "081"].map(
        (suffix) => data.wardrobe.find((p: any) => p.name.endsWith(suffix)).id,
      );
      await route.fulfill({
        json: envelope({
          outfits: [
            { ...look(ids), anchorItemId: data.choices.anchorId ?? null },
          ],
          explanation: "Outfit từ hồ sơ",
        }),
      });
      return;
    }
    imageCalls++;
    const accessory = data.alternatives.find(
        (p: any) => p.category === "Phụ kiện",
      ),
      bag = data.alternatives.find((p: any) => p.category === "Túi xách"),
      oldBag = data.wardrobe.find((p: any) => p.category === "Túi xách"),
      result = refinementFor(data);
    // Every row is valid on its own. The old global uniqueness check rejected
    // this whole successful response instead of consolidating presentation rows.
    result.optionalAccessories = [accessory, accessory, bag].map((p: any) => ({
      itemId: p.id,
      reason: "Cân nhắc theo nhu cầu, chưa thêm vào outfit.",
    }));
    result.alternativeSuggestions = [
      {
        itemId: accessory.id,
        replacesItemId: null,
        reason: "Gợi ý lặp ở danh sách khác.",
      },
      {
        itemId: bag.id,
        replacesItemId: oldBag.id,
        reason: "Thử túi khác khi cần, chưa thay túi đang dùng.",
      },
      {
        itemId: bag.id,
        replacesItemId: oldBag.id,
        reason: "Gợi ý thay thế bị lặp.",
      },
    ];
    await route.fulfill({ json: envelope(result) });
  });
  await enable(page);
  await page
    .locator("input[type=file]")
    .setInputFiles(process.env.WARDROBE_BACKUP_PATH!);
  await expect(
    page.getByRole("heading", { name: "Backup hợp lệ, sẵn sàng khôi phục" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Khôi phục dữ liệu", exact: true })
    .click();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Đã khôi phục dữ liệu thành công." }),
  ).toBeVisible();
  await page.goto("/#/style");
  await page
    .getByRole("combobox", { name: "Món đồ chủ đạo", exact: true })
    .selectOption({ label: "Áo thun đen 011" });
  const generate = () =>
    page
      .getByRole("button", { name: "AI phối đồ cho tôi", exact: true })
      .click();
  await generate();
  const wrapper = page.locator(".refinable-outfit");
  await expect(wrapper.locator(".collage-piece")).toHaveCount(4);
  const originalIds = (await table(page, "recommendationCache")).find(
    (c) => !c.refinement,
  ).response.outfits[0].itemIds;
  async function refine() {
    await wrapper
      .getByRole("button", { name: "Phân tích nâng cao", exact: true })
      .click();
    const dialog = page.getByRole("dialog", {
      name: "AI hoàn thiện outfit",
      exact: true,
    });
    await dialog.getByLabel("Tôi đồng ý gửi các ảnh", { exact: false }).check();
    await dialog
      .getByRole("button", { name: "AI hoàn thiện outfit", exact: true })
      .click();
  }
  await refine();
  await expect(wrapper.locator(".refinement-goal-label")).toHaveText(
    "Thời trang và có gu hơn",
  );
  await expect(wrapper.getByRole("alert")).toHaveCount(0);
  await expect(wrapper.locator(".optional-piece")).toHaveCount(1);
  await expect(wrapper.locator(".alternative-suggestions > p")).toHaveCount(1);
  await expect(wrapper.locator(".collage-piece")).toHaveCount(4);
  const cached = (await table(page, "recommendationCache")).find(
    (c) => c.refinement,
  ).refinement;
  expect(cached.refinedItemIds).toEqual(originalIds);
  expect(cached.addedItemIds).toEqual([]);
  expect(cached.optionalAccessories).toHaveLength(1);
  expect(cached.alternativeSuggestions).toHaveLength(1);
  await wrapper.getByRole("button", { name: "Bản gốc", exact: true }).click();
  await expect(
    wrapper.getByText("Phối từ hồ sơ · không gửi ảnh", { exact: true }),
  ).toBeVisible();
  await generate();
  await refine();
  await expect(
    wrapper.getByText("Kết quả nâng cao từ cache — không gọi API.", {
      exact: true,
    }),
  ).toBeVisible();
  expect(textCalls).toBe(1);
  expect(imageCalls).toBe(1);
  await wrapper
    .getByRole("button", { name: "Lưu outfit", exact: true })
    .first()
    .click();
  await expect.poll(async () => (await table(page, "outfits")).length).toBe(1);
  expect((await table(page, "outfits"))[0].ai.refinement).toEqual(cached);
  await page.reload();
  await page.goto("/#/favorites");
  await expect(page.locator(".optional-piece")).toHaveCount(1);
  await expect(page.locator(".alternative-suggestions > p")).toHaveCount(1);
  expect((await table(page, "outfits"))[0].clothingIds).toEqual(originalIds);
  expect(textCalls).toBe(1);
  expect(imageCalls).toBe(1);
});

test("refinement schema-complexity 400 has a safe local error, never retries, then uses a light contract with strict ID validation", async ({
  page,
}) => {
  let textCalls = 0,
    imageCalls = 0,
    mode = "schema-error";
  const safeError =
    "The specified schema produces a constraint that has too many states for serving. Typical causes of this error are schemas with lots of text, schemas with long array length limits.";
  await page.route(api, async (route) => {
    const body = route.request().postDataJSON(),
      data = parseInput(body);
    if (!body.contents[0].parts.some((p: any) => p.inlineData)) {
      textCalls++;
      await route.fulfill({ json: envelope(responseFor(body)) });
      return;
    }
    imageCalls++;
    const schema = body.generationConfig.responseJsonSchema;
    // Guard the contract at the real browser request boundary, without pretending to emulate Google's compiler.
    expect(JSON.stringify(schema)).not.toMatch(
      /"(?:minItems|maxItems|minimum|maximum|anyOf)":/,
    );
    expect(
      schema.properties.stylingActions.items.properties.alternativeGroup.type,
    ).toEqual(["string", "null"]);
    if (mode === "schema-error") {
      await route.fulfill({
        status: 400,
        json: {
          error: {
            code: 400,
            status: "INVALID_ARGUMENT",
            message: safeError + " PRIVATE-CANARY",
          },
        },
      });
      return;
    }
    const result = refinementFor(data);
    if (mode === "invalid-id") {
      result.refinedItemIds.push("invented-accessory");
      result.addedItemIds = ["invented-accessory"];
    }
    await route.fulfill({ json: envelope(result) });
  });
  await enable(page);
  for (const [name, category] of [
    ["ao-trang", "Áo"],
    ["quan-den", "Quần"],
    ["giay", "Giày dép"],
  ])
    await upload(page, name!, category!);
  await page.goto("/#/style");
  await page
    .getByRole("button", { name: "AI phối đồ cho tôi", exact: true })
    .click();
  const wrapper = page.locator(".refinable-outfit");
  async function start() {
    await wrapper
      .getByRole("button", { name: "Phân tích nâng cao", exact: true })
      .click();
    const dialog = page.getByRole("dialog", {
      name: "AI hoàn thiện outfit",
      exact: true,
    });
    await dialog.getByLabel("Tôi đồng ý gửi các ảnh", { exact: false }).check();
    await dialog
      .getByRole("button", { name: "AI hoàn thiện outfit", exact: true })
      .click();
  }
  await start();
  await expect(wrapper.getByRole("alert")).toContainText(
    "cấu trúc phản hồi quá phức tạp",
  );
  await expect(wrapper.getByRole("alert")).not.toContainText("PRIVATE-CANARY");
  await expect(wrapper.locator(".collage-piece")).toHaveCount(3);
  await expect(
    wrapper.getByText("Phối từ hồ sơ · không gửi ảnh", { exact: true }),
  ).toBeVisible();
  await page.waitForTimeout(250);
  expect(imageCalls).toBe(1);
  expect(textCalls).toBe(1);
  expect(
    (await table(page, "recommendationCache")).some((c) => c.refinement),
  ).toBe(false);
  mode = "invalid-id";
  await start();
  await expect(wrapper.getByRole("alert")).toContainText("ID không tồn tại");
  expect(
    (await table(page, "recommendationCache")).some((c) => c.refinement),
  ).toBe(false);
  mode = "valid";
  await start();
  await expect(wrapper.locator(".refinement-goal-label")).toHaveText(
    "Thời trang và có gu hơn",
  );
  expect(imageCalls).toBe(3);
  expect(textCalls).toBe(1);
  await wrapper.getByRole("button", { name: "Bản gốc", exact: true }).click();
  await expect(
    wrapper.getByText("Phối từ hồ sơ · không gửi ảnh", { exact: true }),
  ).toBeVisible();
});

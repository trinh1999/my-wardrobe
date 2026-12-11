import { test, expect } from "@playwright/test";
import path from "node:path";
const fixture = (name: string) =>
  path.join(process.cwd(), "tests/fixtures", name + ".jpg");
async function add(
  page: import("@playwright/test").Page,
  name: string,
  category: string,
) {
  await page.getByRole("button", { name: "Thêm quần áo", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.locator("input[type=file]").first().setInputFiles(fixture(name));
  await expect(dialog.getByLabel("Tên món đồ")).toBeVisible();
  await dialog.getByLabel("Tên món đồ").fill(name);
  await dialog
    .getByRole("combobox", { name: "Danh mục", exact: true })
    .selectOption(category);
  await dialog
    .getByRole("button", { name: "Lưu vào tủ đồ", exact: true })
    .click();
  await expect(dialog).not.toBeVisible();
}
test("empty dashboard, upload, CRUD, recommendations, favorites and ZIP restore", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Tủ đồ đang chờ bạn" }),
  ).toBeVisible();
  await page.screenshot({
    path: "test-results/home-desktop.png",
    fullPage: true,
  });
  for (const [name, category] of [
    ["ao-linen", "Áo"],
    ["ao-xanh", "Áo"],
    ["ao-trang", "Áo"],
    ["quan-den", "Quần"],
    ["quan-be", "Quần"],
    ["giay", "Giày dép"],
  ])
    await add(page, name!, category!);
  await page.goto("/#/wardrobe");
  await expect(page.locator(".clothing-card")).toHaveCount(6);
  await page.reload();
  await expect(page.locator(".clothing-card")).toHaveCount(6);
  // Compression, Canvas color analysis and Blob persistence are verified in a real browser.
  const persisted = await page.evaluate(async () => {
    return new Promise<{ size: number; width: number; type: string }>(
      (resolve, reject) => {
        const request = indexedDB.open("my-wardrobe");
        request.onsuccess = () => {
          const db = request.result;
          const read = db
            .transaction("clothes")
            .objectStore("clothes")
            .getAll();
          read.onsuccess = async () => {
            const c = read.result[0];
            const image = await createImageBitmap(c.image);
            resolve({
              size: c.image.size,
              width: image.width,
              type: c.image.type,
            });
            image.close();
            db.close();
          };
          read.onerror = () => reject(read.error);
        };
      },
    );
  });
  expect(persisted.width).toBe(1200);
  expect(persisted.type).toBe("image/webp");
  expect(persisted.size).toBeLessThan(100000);
  await page.getByLabel("Tìm theo tên").fill("ao-linen");
  await expect(page.locator(".clothing-card")).toHaveCount(1);
  await page
    .getByRole("button", { name: "Yêu thích ao-linen", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Bỏ yêu thích ao-linen" }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Xem ao-linen", exact: true }).click();
  let dialog = page.getByRole("dialog");
  await dialog.getByLabel("Tên món đồ").fill("Áo linen yêu thích");
  await dialog
    .getByRole("button", { name: "Lưu thay đổi", exact: true })
    .click();
  await expect(dialog).not.toBeVisible();
  await page.getByLabel("Tìm theo tên").fill("");
  await page.getByRole("button", { name: "Bộ lọc" }).click();
  await page
    .getByRole("combobox", { name: "Phong cách", exact: true })
    .selectOption("Tối giản");
  await expect(page.locator(".clothing-card")).toHaveCount(6);
  await page.goto("/#/style");
  await page
    .getByRole("combobox", { name: "Món đồ chủ đạo", exact: true })
    .selectOption({ label: "Áo linen yêu thích" });
  await page
    .getByRole("button", { name: "Gợi ý phối đồ", exact: true })
    .click();
  await expect(page.locator(".outfit-card")).toHaveCount(2);
  const first = page.locator(".outfit-card").first();
  await first
    .getByRole("button", { name: "Lưu outfit", exact: true })
    .first()
    .click();
  await expect(
    first.getByRole("button", { name: "Đã lưu", exact: true }),
  ).toBeVisible();
  await first.getByRole("button", { name: "Đổi món", exact: true }).click();
  await expect(
    first.getByRole("heading", { name: "Đổi một món cùng danh mục" }),
  ).toBeVisible();
  await first.locator(".swap-panel select").first().selectOption({ index: 1 });
  await expect(first.locator(".swap-panel")).not.toBeVisible();
  await page.screenshot({
    path: "test-results/outfits-desktop.png",
    fullPage: true,
  });
  await page.goto("/#/favorites");
  await expect(page.locator(".outfit-card")).toHaveCount(1);
  await page.getByRole("button", { name: "Đã mặc", exact: true }).click();
  await expect(page.getByText("1 lần mặc", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Chỉnh sửa", exact: true }).click();
  await page.getByLabel("Tên outfit").fill("Đi làm thứ hai");
  await page.getByLabel("Ghi chú", { exact: true }).fill("Ghi chú cá nhân");
  await page.getByRole("button", { name: "Lưu thay đổi", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Đi làm thứ hai", exact: true }),
  ).toBeVisible();
  await page.goto("/#/settings");
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Xuất backup ZIP" }).click();
  const download = await downloading;
  const backup = await download.path();
  expect(backup).toBeTruthy();
  // Destructive controls must request confirmation; isolated test context contains disposable fixtures only.
  await page.getByRole("button", { name: "Xóa dữ liệu", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Hủy", exact: true }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await page.locator("input[type=file]").setInputFiles(backup!);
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
    .getByRole("button", { name: "Thay thế dữ liệu", exact: true })
    .click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Đã khôi phục dữ liệu thành công." }),
  ).toBeVisible();
  await expect(page.getByRole("alert")).not.toBeVisible();
  await page.goto("/#/favorites");
  await expect(
    page.getByRole("heading", { name: "Đi làm thứ hai" }),
  ).toBeVisible();
  await expect(page.getByText("1 lần mặc", { exact: true })).toBeVisible();
  await page.goto("/#/wardrobe");
  await page.getByRole("button", { name: "Xem ao-xanh", exact: true }).click();
  await page
    .getByRole("button", { name: "Xóa món đồ", exact: true })
    .first()
    .click();
  await page
    .getByRole("dialog")
    .last()
    .getByRole("button", { name: "Xóa món đồ", exact: true })
    .click();
  await expect(page.locator(".clothing-card")).toHaveCount(5);
  expect(errors).toEqual([]);
});
test("mobile navigation, no overflow, empty and editor states", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(
    page.getByRole("navigation", { name: "Điều hướng di động" }),
  ).toBeVisible();
  await page.screenshot({
    path: "test-results/home-mobile.png",
    fullPage: true,
  });
  for (const route of ["", "wardrobe", "style", "favorites", "settings"]) {
    await page.goto("/#/" + route);
    await expect(page.locator("h1")).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await page.getByRole("button", { name: "Thêm quần áo", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Thêm món đồ mới" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "Đóng", exact: true }).click();
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
test("production service worker caches all routes offline without losing IndexedDB", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await add(page, "ao-linen", "Áo");
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator("h1")).toBeVisible();
  await expect(page.getByText("Đang offline", { exact: true })).toBeVisible();
  for (const route of ["wardrobe", "style", "favorites", "settings"]) {
    await page.goto("/#/" + route);
    await expect(page.locator("h1")).toBeVisible();
  }
  await page.goto("/#/wardrobe");
  await expect(page.locator(".clothing-card")).toHaveCount(1);
  await expect(page.locator(".clothing-card img")).toBeVisible();
  expect(
    await page
      .locator(".clothing-card img")
      .evaluate(
        (image: HTMLImageElement) => image.complete && image.naturalWidth > 0,
      ),
  ).toBe(true);
});

test("multiple uploads, invalid files and populated mobile wardrobe", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#/wardrobe");
  await page.getByRole("button", { name: "Thêm quần áo", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog
    .locator("input[type=file]")
    .first()
    .setInputFiles([fixture("ao-linen"), fixture("quan-den")]);
  await expect(dialog.locator(".draft-strip button")).toHaveCount(2);
  await dialog
    .getByLabel("Tên món đồ")
    .fill("Áo linen với một tên rất dài để kiểm tra hiển thị trên điện thoại");
  await dialog.getByRole("button", { name: "Sửa ảnh 2", exact: true }).click();
  await dialog
    .getByRole("combobox", { name: "Danh mục", exact: true })
    .selectOption("Quần");
  await dialog
    .getByRole("button", { name: "Lưu vào tủ đồ", exact: true })
    .click();
  await expect(dialog).not.toBeVisible();
  await expect(page.locator(".clothing-card")).toHaveCount(2);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "test-results/wardrobe-mobile.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "Quần", exact: true }).click();
  await expect(page.locator(".clothing-card")).toHaveCount(1);
  await page.getByRole("button", { name: "Thêm quần áo", exact: true }).click();
  await page
    .getByRole("dialog")
    .locator("input[type=file]")
    .first()
    .setInputFiles({
      name: "broken.jpg",
      mimeType: "image/jpeg",
      buffer: Buffer.from("not an image"),
    });
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "không đọc được ảnh",
  );
  await expect(
    page.getByRole("button", { name: "Lưu vào tủ đồ", exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Đóng", exact: true }).click();
});

test("service worker update prompts before reload and preserves personal data", async ({
  page,
}) => {
  const { readFile, writeFile } = await import("node:fs/promises");
  const worker = path.join(process.cwd(), "dist/sw.js");
  const original = await readFile(worker, "utf8");
  await page.goto("/");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await add(page, "ao-linen", "Áo");
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  try {
    // Change only the generated worker artifact so the real browser detects a new version.
    await writeFile(worker, original + "\n// E2E update: " + Date.now());
    await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      await registration!.update();
    });
    await expect(
      page.getByText("Phiên bản mới đã sẵn sàng.", { exact: true }),
    ).toBeVisible({ timeout: 20000 });
    await Promise.all([
      page.waitForEvent("load"),
      page.getByRole("button", { name: "Cập nhật", exact: true }).click(),
    ]);
    await expect(page.locator("h1")).toBeVisible();
    await page.goto("/#/wardrobe");
    await expect(page.locator(".clothing-card")).toHaveCount(1);
    await expect(page.locator(".clothing-card img")).toBeVisible();
  } finally {
    await writeFile(worker, original);
  }
});

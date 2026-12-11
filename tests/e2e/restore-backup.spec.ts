import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import JSZip from "jszip";
import { makeBackupZip } from "../backup-fixture";

interface CloneProbe {
  invalid: { table: string; id: string }[];
  written: string[];
  failOn: string | null;
}
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const probe: CloneProbe = { invalid: [], written: [], failOn: null };
    (window as unknown as { restoreProbe: CloneProbe }).restoreProbe = probe;
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, ...args) {
      try {
        structuredClone(value);
      } catch {
        probe.invalid.push({ table: this.name, id: value.id });
      }
      if (this.name === "clothes" && value.id === probe.failOn)
        throw new DOMException("Injected write failure", "DataError");
      const request = put.call(this, value, ...args);
      if (this.name === "clothes")
        request.addEventListener("success", () => probe.written.push(value.id));
      return request;
    };
  });
});
async function importZip(
  page: Page,
  zip: Uint8Array,
  mode: "merge" | "replace",
  count: number,
) {
  await page.goto("/#/settings");
  await page.locator("input[type=file]").setInputFiles({
    name: "restore-regression.zip",
    mimeType: "application/zip",
    buffer: Buffer.from(zip),
  });
  await expect(
    page.getByRole("heading", { name: "Backup hợp lệ, sẵn sàng khôi phục" }),
  ).toBeVisible();
  await expect(page.locator(".restore-preview")).toContainText(
    `${count} món đồ`,
  );
  await page
    .getByRole("combobox", { name: "Cách khôi phục", exact: true })
    .selectOption(mode);
}
async function restore(page: Page, mode: "merge" | "replace") {
  await page
    .getByRole("button", { name: "Khôi phục dữ liệu", exact: true })
    .click();
  if (mode === "replace") {
    await expect(page.getByRole("dialog")).toBeVisible();
    await page
      .getByRole("button", { name: "Thay thế dữ liệu", exact: true })
      .click();
  }
}
async function restored(page: Page) {
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Đã khôi phục dữ liệu thành công." }),
  ).toBeVisible();
  await expect(page.getByRole("alert")).not.toBeVisible();
  await expect(page.locator(".restore-preview")).not.toBeVisible();
  expect(
    await page.evaluate(
      () =>
        (window as unknown as { restoreProbe: CloneProbe }).restoreProbe
          .invalid,
    ),
  ).toEqual([]);
}
async function records(page: Page) {
  return page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("my-wardrobe");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const items = await new Promise<any[]>((resolve, reject) => {
        const request = database
          .transaction("clothes")
          .objectStore("clothes")
          .getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      return Promise.all(
        items.map(async (item) => ({
          id: item.id,
          name: item.name,
          blob: item.image instanceof Blob,
          type: item.image.type,
          bytes: item.image.size,
          hash: Array.from(
            new Uint8Array(
              await crypto.subtle.digest(
                "SHA-256",
                await item.image.arrayBuffer(),
              ),
            ),
          )
            .map((b) => b.toString(16).padStart(2, "0"))
            .join(""),
        })),
      );
    } finally {
      database.close();
    }
  });
}
async function seedLocal(page: Page, bytes: Uint8Array) {
  await importZip(page, await makeBackupZip(1, bytes), "merge", 1);
  await restore(page, "merge");
  await restored(page);
  await page.goto("/#/wardrobe");
  await page
    .getByRole("button", { name: "Xem Món đồ backup 1", exact: true })
    .click();
  await page.getByLabel("Tên món đồ").fill("Tên đã sửa trên thiết bị");
  await page.getByRole("button", { name: "Lưu thay đổi", exact: true }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await importZip(
    page,
    await makeBackupZip(1, bytes, "image/jpeg", "local"),
    "merge",
    1,
  );
  await restore(page, "merge");
  await restored(page);
}
for (const count of [1, 100])
  for (const mode of ["merge", "replace"] as const) {
    test(`Restore UI: ${count} Blob records, ${mode}, duplicate IDs and reload`, async ({
      page,
    }, testInfo) => {
      const bytes = new Uint8Array(
        await readFile(path.join(process.cwd(), "tests/fixtures/ao-linen.jpg")),
      );
      await seedLocal(page, bytes);
      await importZip(page, await makeBackupZip(count, bytes), mode, count);
      await restore(page, mode);
      await restored(page);
      const result = await records(page);
      expect(result.map((c) => c.id).sort()).toEqual(
        [
          ...Array.from(
            { length: count },
            (_, i) => `restore-${String(i + 1).padStart(3, "0")}`,
          ),
          ...(mode === "merge" ? ["local-001"] : []),
        ].sort(),
      );
      expect(result.find((c) => c.id === "restore-001")!.name).toBe(
        mode === "merge" ? "Tên đã sửa trên thiết bị" : "Món đồ backup 1",
      );
      for (const entry of result) {
        expect(entry.blob).toBe(true);
        expect(entry.type).toBe("image/jpeg");
        expect(entry.hash).toBe(
          createHash("sha256").update(bytes).digest("hex"),
        );
      }
      await page.reload();
      expect(await records(page)).toEqual(result);
      await page.goto("/#/wardrobe");
      await expect(page.locator(".clothing-card")).toHaveCount(result.length);
      await expect
        .poll(() =>
          page
            .locator(".clothing-card img")
            .first()
            .evaluate(
              (img: HTMLImageElement) => img.complete && img.naturalWidth > 0,
            ),
        )
        .toBe(true);
      if (count === 100)
        await page.screenshot({
          path: testInfo.outputPath(`restored-${mode}-100.png`),
          fullPage: true,
        });
    });
  }
for (const mode of ["merge", "replace"] as const) {
  test(`Restore UI: ${mode} rolls back a later write failure and allows retry`, async ({
    page,
  }) => {
    const bytes = new Uint8Array(
      await readFile(path.join(process.cwd(), "tests/fixtures/ao-linen.jpg")),
    );
    await importZip(
      page,
      await makeBackupZip(1, bytes, "image/jpeg", "local"),
      "merge",
      1,
    );
    await restore(page, "merge");
    await restored(page);
    const before = await records(page);
    await importZip(page, await makeBackupZip(2, bytes), mode, 2);
    await page.evaluate(() => {
      const probe = (window as unknown as { restoreProbe: CloneProbe })
        .restoreProbe;
      probe.written = [];
      probe.failOn = "restore-002";
    });
    await restore(page, mode);
    await expect(page.getByRole("alert")).toContainText(
      "Dữ liệu backup không hợp lệ để lưu",
    );
    expect(
      await page.evaluate(
        () =>
          (window as unknown as { restoreProbe: CloneProbe }).restoreProbe
            .written,
      ),
    ).toContain("restore-001");
    expect(await records(page)).toEqual(before);
    await page.evaluate(() => {
      (window as unknown as { restoreProbe: CloneProbe }).restoreProbe.failOn =
        null;
    });
    await restore(page, mode);
    await restored(page);
    expect((await records(page)).length).toBe(mode === "merge" ? 3 : 2);
  });
}
for (const mode of ["merge", "replace"] as const) {
  test(`real demo ZIP: 100 WebP records restore through ${mode} UI`, async ({
    page,
  }, testInfo) => {
    test.skip(
      !process.env.WARDROBE_BACKUP_PATH,
      "Set WARDROBE_BACKUP_PATH to run the external sample.",
    );
    const buffer = await readFile(process.env.WARDROBE_BACKUP_PATH!);
    const zip = await JSZip.loadAsync(buffer);
    const manifest = JSON.parse(
      await zip.file("manifest.json")!.async("string"),
    );
    expect(manifest.schemaVersion).toBe(1);
    expect(manifest.clothes).toHaveLength(100);
    expect(manifest.outfits).toHaveLength(0);
    expect(manifest.wearHistory).toHaveLength(0);
    await importZip(page, new Uint8Array(buffer), mode, 100);
    await restore(page, mode);
    await restored(page);
    const result = await records(page);
    expect(result).toHaveLength(100);
    for (const record of manifest.clothes) {
      const saved = result.find((c) => c.id === record.id)!;
      expect(saved).toBeDefined();
      expect(saved.name).toBe(record.name);
      expect(saved.blob).toBe(true);
      expect(saved.type).toBe(record.image.type);
      expect(saved.hash).toBe(
        createHash("sha256")
          .update(await zip.file(record.image.path)!.async("uint8array"))
          .digest("hex"),
      );
    }
    await page.reload();
    expect(await records(page)).toEqual(result);
    await testInfo.attach("sample-verification.json", {
      body: JSON.stringify({
        mode,
        count: result.length,
        zipSha256: createHash("sha256").update(buffer).digest("hex"),
        allImageHashesMatch: true,
      }),
      contentType: "application/json",
    });
  });
}

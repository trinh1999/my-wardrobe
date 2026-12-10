import { test, expect } from "@playwright/test";
const base = process.env.VITE_BASE_PATH || "/";
test("deployment base, manifest, icons, hash reload and offline route assets", async ({
  page,
  context,
  request,
}) => {
  await page.goto(base + "#/wardrobe");
  await expect(
    page.getByRole("heading", { name: "Tủ đồ của bạn." }),
  ).toBeVisible();
  await page.reload();
  await expect(page.locator("h1")).toBeVisible();
  const manifestResponse = await request.get(base + "manifest.webmanifest");
  expect(manifestResponse.ok()).toBe(true);
  const manifest = await manifestResponse.json();
  expect(manifest.start_url).toBe(base);
  expect(manifest.scope).toBe(base);
  for (const icon of manifest.icons) {
    const response = await request.get(base + icon.src);
    expect(response.ok()).toBe(true);
    expect(response.headers()["content-type"]).toContain("image/png");
  }
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator("h1")).toBeVisible();
  for (const route of ["style", "favorites", "settings"]) {
    await page.goto(base + "#/" + route);
    await expect(page.locator("h1")).toBeVisible();
  }
});

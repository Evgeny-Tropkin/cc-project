import { expect, test } from "@playwright/test";

const snapshotVessel = {
  id: "123456789",
  name: "Synthetic vessel",
  lat: 51.2,
  lon: 1.7,
  speedKnots: null,
  courseDeg: null,
  timestamp: "2026-01-02T03:04:05.000Z",
  source: "aisstream",
};

test.beforeEach(async ({ page }) => {
  await page.route("https://tile.openstreetmap.org/**", (route) => route.abort());
});

test("demo vessel moves and its selected card displays the updated coordinates", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-01-02T03:04:00.000Z") });
  await page.goto("/");
  const marker = page.locator('.leaflet-marker-icon[data-vessel-id="demo-1"]');
  await expect(marker).toBeVisible();
  await marker.click();
  const card = page.getByRole("region", { name: "Данные судна" });
  await expect(card).toContainText("51.00000, 1.45000");
  const before = await marker.boundingBox();
  if (!before) throw new Error("Demo vessel marker has no bounding box");

  await page.clock.runFor(2_000);

  const after = await marker.boundingBox();
  if (!after) throw new Error("Demo vessel marker has no bounding box after movement");
  expect({ x: after.x, y: after.y }).not.toEqual({ x: before.x, y: before.y });
  await expect(card).toContainText("51.01500, 1.47000");
});

test("demo vessel stops at route end with zero speed, last course, and last-step time", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-01-02T03:04:00.000Z") });
  await page.goto("/");
  const marker = page.locator('.leaflet-marker-icon[data-vessel-id="demo-1"]');
  await expect(marker).toBeVisible();
  await marker.click();
  const card = page.getByRole("region", { name: "Данные судна" });

  await page.clock.runFor(20_000);
  await expect(card).toContainText("51.13500, 1.63000");
  await expect(card).toContainText("0 уз");
  await expect(card).toContainText("40°");
  await expect(card).toContainText("03:04:18 UTC");
  const positionAtEnd = await marker.evaluate((element) => ({ left: (element as HTMLElement).style.left, top: (element as HTMLElement).style.top }));

  await page.clock.runFor(4_000);

  const positionAfterEnd = await marker.evaluate((element) => ({ left: (element as HTMLElement).style.left, top: (element as HTMLElement).style.top }));
  expect(positionAfterEnd).toEqual(positionAtEnd);
  await expect(card).toContainText("51.13500, 1.63000");
  await expect(card).toContainText("0 уз");
});

test("shows the specified R2 state when the snapshot endpoint returns an error", async ({ page }) => {
  await page.route("/api/snapshot", (route) => route.fulfill({
    status: 502,
    contentType: "application/json",
    body: JSON.stringify({ ok: false, error: { code: "synthetic_error", message: "Synthetic failure" } }),
  }));
  await page.goto("/");
  await page.getByRole("button", { name: "Загрузить настоящие позиции" }).click();
  await expect(page.locator(".leaflet-marker-icon[data-vessel-id]")).toHaveCount(0);
  await expect(page.getByTestId("data-source")).toHaveText("Данных на карте нет");
  await expect(page.locator('.snapshot-message[role="alert"]')).toHaveText("Не удалось получить данные: Synthetic failure");
});

test("shows the specified R2 state for an empty snapshot", async ({ page }) => {
  await page.route("/api/snapshot", (route) => route.fulfill({
    contentType: "application/json",
    body: JSON.stringify({ ok: true, vessels: [], collectedAt: "2026-01-02T03:04:10.000Z", count: 0, truncated: false, reason: "window_elapsed" }),
  }));
  await page.goto("/");
  await page.getByRole("button", { name: "Загрузить настоящие позиции" }).click();
  await expect(page.locator(".leaflet-marker-icon[data-vessel-id]")).toHaveCount(0);
  await expect(page.getByTestId("data-source")).toContainText("судов: 0");
  await expect(page.getByRole("status")).toHaveText("За время сбора позиции не получены");
});

test("shows unknown speed and course as neutral for a snapshot vessel", async ({ page }) => {
  await page.route("/api/snapshot", (route) => route.fulfill({
    contentType: "application/json",
    body: JSON.stringify({ ok: true, vessels: [snapshotVessel], collectedAt: "2026-01-02T03:04:10.000Z", count: 1, truncated: false, reason: "window_elapsed" }),
  }));
  await page.goto("/");
  await page.getByRole("button", { name: "Загрузить настоящие позиции" }).click();
  const marker = page.locator('.leaflet-marker-icon[data-vessel-id="123456789"]');
  await expect(marker).toHaveAttribute("data-icon", "neutral");
  await marker.click();
  const card = page.getByRole("region", { name: "Данные судна" });
  await expect(card.locator("div").filter({ hasText: "Скорость:" }).first()).toContainText("Нет данных");
  await expect(card.locator("div").filter({ hasText: "Курс:" }).first()).toContainText("Нет данных");
});

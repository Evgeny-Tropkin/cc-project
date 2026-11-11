import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("https://tile.openstreetmap.org/**", (route) => route.abort());
});

test("selecting a vessel opens its card and selecting it again keeps it open", async ({ page }) => {
  await page.goto("/");

  const vessels = page.locator(".leaflet-marker-icon[data-vessel-id]");
  await expect(vessels).toHaveCount(3);

  const vessel = vessels.first();
  const vesselId = await vessel.getAttribute("data-vessel-id");
  if (!vesselId) throw new Error("Vessel marker is missing its data-vessel-id");

  await vessel.click();
  const card = page.getByRole("region", { name: "Данные судна" });
  await expect(card).toContainText(vesselId);

  await vessel.click();
  await expect(card).toBeVisible();
  await expect(card).toContainText(vesselId);
});

test("loads an AIS snapshot, replaces demo vessels, and supports selecting a real vessel", async ({ page }) => {
  let releaseSnapshot: (() => void) | undefined;
  await page.route("/api/snapshot", async (route) => {
    await new Promise<void>((resolve) => { releaseSnapshot = resolve; });
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        vessels: [{ id: "123456789", name: "Test Vessel", lat: 51, lon: 1, speedKnots: 12, courseDeg: 90, timestamp: "2026-01-02T03:04:05.000Z", source: "aisstream" }],
        collectedAt: "2026-01-02T03:04:10.000Z",
        windowSeconds: 15,
        count: 1,
        truncated: false,
        reason: "window_elapsed",
      }),
    });
  });
  await page.goto("/");
  await expect(page.locator(".leaflet-marker-icon[data-vessel-id]")).toHaveCount(3);
  await page.locator(".leaflet-marker-icon[data-vessel-id]").first().click();
  const card = page.getByRole("region", { name: "Данные судна" });
  const button = page.getByRole("button", { name: "Загрузить настоящие позиции" });
  await button.click();
  await expect(page.getByTestId("data-source")).toHaveText("Демонстрационные данные");
  await expect(page.getByTestId("attempt-result")).toHaveText("Загрузка…");
  await expect(button).toBeDisabled();
  await expect(card).toBeVisible();
  if (!releaseSnapshot) throw new Error("Snapshot request did not reach the route handler");
  releaseSnapshot();
  await expect(page.locator(".leaflet-marker-icon[data-vessel-id]")).toHaveCount(1);
  await expect(page.locator(".leaflet-marker-icon[data-vessel-id]")).toHaveAttribute("data-vessel-id", "123456789");
  await expect(page.getByTestId("data-source")).toHaveText("AISStream · снимок за 15 с · получен 03:04:10 UTC · судов: 1 · выборка неполная");
  await expect(page.getByTestId("attempt-result")).toHaveText("Попытка 03:04:10 UTC: получено судов: 1");
  await expect(card).toHaveCount(0);
  await page.locator(".leaflet-marker-icon[data-vessel-id]").click();
  await expect(card).toContainText("Test Vessel");
});

test("preserves the demo dataset and source label after an empty snapshot", async ({ page }) => {
  await page.route("/api/snapshot", (route) => route.fulfill({
    contentType: "application/json",
    body: JSON.stringify({ ok: true, vessels: [], collectedAt: "2026-01-02T03:04:10.000Z", windowSeconds: 15, count: 0, truncated: false, reason: "window_elapsed" }),
  }));
  await page.goto("/");
  await expect(page.locator(".leaflet-marker-icon[data-vessel-id]")).toHaveCount(3);
  await page.getByRole("button", { name: "Загрузить настоящие позиции" }).click();
  await expect(page.getByTestId("data-source")).toHaveText("Демонстрационные данные");
  await expect(page.getByTestId("attempt-result")).toHaveText("Попытка 03:04:10 UTC: за время сбора позиции не получены");
  await expect(page.locator(".leaflet-marker-icon[data-vessel-id]")).toHaveCount(3);
});

test("preserves the demo dataset and shows the server error result", async ({ page }) => {
  await page.route("/api/snapshot", (route) => route.fulfill({
    status: 502,
    contentType: "application/json",
    body: JSON.stringify({ ok: false, attemptedAt: "2026-01-02T03:04:10.000Z", error: { code: "no_api_key", message: "Ключ AISStream не настроен" } }),
  }));
  await page.goto("/");
  await expect(page.locator(".leaflet-marker-icon[data-vessel-id]")).toHaveCount(3);
  await page.getByRole("button", { name: "Загрузить настоящие позиции" }).click();
  await expect(page.getByTestId("data-source")).toHaveText("Демонстрационные данные");
  await expect(page.getByTestId("attempt-result")).toHaveText("Попытка 03:04:10 UTC: не удалось получить данные: Ключ AISStream не настроен");
  await expect(page.locator(".leaflet-marker-icon[data-vessel-id]")).toHaveCount(3);
});

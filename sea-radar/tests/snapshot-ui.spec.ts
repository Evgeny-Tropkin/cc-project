import { expect, test, type Page } from "@playwright/test";
import type { Vessel } from "../app/vessel";

const firstVessel = {
  id: "123456789",
  name: "First synthetic vessel",
  lat: 51.0,
  lon: 1.45,
  speedKnots: 12,
  courseDeg: 90,
  timestamp: "2026-01-02T03:04:05.000Z",
  source: "aisstream" as const,
};
const replacementVessel = {
  ...firstVessel,
  name: "Updated synthetic vessel",
  lat: 51.01,
  lon: 1.46,
  timestamp: "2026-01-02T03:05:06.000Z",
};

function success(vessels: Vessel[], collectedAt: string, truncated = false) {
  return {
    ok: true,
    vessels,
    collectedAt,
    windowSeconds: 15,
    count: vessels.length,
    truncated,
    reason: truncated ? "limit_reached" : "window_elapsed",
  };
}

async function installTilesAndOpen(page: Page) {
  await page.route("https://tile.openstreetmap.org/**", (route) => route.abort());
  await page.goto("/");
}

async function requestSnapshot(page: Page) {
  await page.getByRole("button", { name: "Загрузить настоящие позиции" }).click();
}

test("snapshot UI shows attempt status separately and replaces data only on non-empty success", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-01-02T03:04:00.000Z") });
  await page.route("/api/snapshot", (route) => route.fulfill({
    contentType: "application/json",
    body: JSON.stringify(success([firstVessel], "2026-01-02T12:00:00.000Z")),
  }));
  await installTilesAndOpen(page);
  await expect(page.getByTestId("attempt-result")).toHaveCount(0);
  await requestSnapshot(page);
  await expect(page.getByTestId("data-source")).toHaveText("AISStream · снимок за 15 с · получен 12:00:00 UTC · судов: 1 · выборка неполная");
  await expect(page.getByTestId("attempt-result")).toHaveText("Попытка 12:00:00 UTC: получено судов: 1");
  const realMarker = page.locator('.leaflet-marker-icon[data-vessel-id="123456789"]');
  await expect(realMarker).toBeVisible();
  await expect(page.locator('.leaflet-marker-icon[data-vessel-id^="demo-"]')).toHaveCount(0);
  const positionAfterSuccess = await realMarker.evaluate((element) => ({ left: (element as HTMLElement).style.left, top: (element as HTMLElement).style.top }));
  await page.clock.runFor(6_000);
  const positionAfterTicks = await realMarker.evaluate((element) => ({ left: (element as HTMLElement).style.left, top: (element as HTMLElement).style.top }));
  expect(positionAfterTicks).toEqual(positionAfterSuccess);
});

test("snapshot UI retains the last successful data through loading, empty, and error attempts", async ({ page }) => {
  let requestNumber = 0;
  let releaseSecond: (() => void) | undefined;
  await page.route("/api/snapshot", async (route) => {
    requestNumber += 1;
    if (requestNumber === 1) {
      await route.fulfill({ contentType: "application/json", body: JSON.stringify(success([firstVessel], "2026-01-02T12:00:00.000Z")) });
    } else if (requestNumber === 2) {
      await new Promise<void>((resolve) => { releaseSecond = resolve; });
      await route.fulfill({ contentType: "application/json", body: JSON.stringify({ ok: true, vessels: [], collectedAt: "2026-01-02T12:01:00.000Z", count: 0, truncated: false, reason: "window_elapsed" }) });
    } else {
      await route.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ ok: false, attemptedAt: "2026-01-02T12:01:00.000Z", error: { message: "Synthetic failure" } }) });
    }
  });
  await installTilesAndOpen(page);
  const button = page.getByRole("button", { name: "Загрузить настоящие позиции" });
  const markers = page.locator(".leaflet-marker-icon[data-vessel-id]");
  await button.click();
  await expect(page.getByTestId("data-source")).toContainText("получен 12:00:00 UTC");
  await expect(markers).toHaveCount(1);

  await button.click();
  await expect(page.getByTestId("attempt-result")).toHaveText("Загрузка…");
  await expect(button).toBeDisabled();
  await expect(markers).toHaveCount(1);
  await expect(page.getByTestId("data-source")).toContainText("получен 12:00:00 UTC");
  if (!releaseSecond) throw new Error("Second snapshot request did not reach the route handler");
  releaseSecond();
  await expect(page.getByTestId("attempt-result")).toHaveText("Попытка 12:01:00 UTC: за время сбора позиции не получены");
  await expect(markers).toHaveCount(1);
  await expect(page.getByTestId("data-source")).toContainText("получен 12:00:00 UTC");

  await button.click();
  await expect(page.getByTestId("attempt-result")).toHaveText("Попытка 12:01:00 UTC: не удалось получить данные: Synthetic failure");
  await expect(markers).toHaveCount(1);
  await expect(page.getByTestId("data-source")).toContainText("получен 12:00:00 UTC");
});

test("snapshot UI preserves demo vessels on a missing-key error and displays server attempt time", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-01-02T03:04:00.000Z") });
  await page.route("/api/snapshot", (route) => route.fulfill({
    status: 502,
    contentType: "application/json",
    body: JSON.stringify({ ok: false, attemptedAt: "2026-01-02T03:04:10.000Z", error: { code: "no_api_key", message: "Ключ AISStream не настроен" } }),
  }));
  await installTilesAndOpen(page);
  const marker = page.locator('.leaflet-marker-icon[data-vessel-id="demo-1"]');
  const before = await marker.boundingBox();
  await requestSnapshot(page);
  await expect(page.getByTestId("data-source")).toHaveText("Демонстрационные данные");
  await expect(page.getByTestId("attempt-result")).toHaveText("Попытка 03:04:10 UTC: не удалось получить данные: Ключ AISStream не настроен");
  await expect(page.locator(".leaflet-marker-icon[data-vessel-id]")).toHaveCount(3);
  await page.clock.runFor(2_000);
  const after = await marker.boundingBox();
  expect({ x: after?.x, y: after?.y }).not.toEqual({ x: before?.x, y: before?.y });
});

test("snapshot UI refreshes a selected vessel if it remains in the next dataset and closes its card otherwise", async ({ page }) => {
  let call = 0;
  await page.route("/api/snapshot", (route) => {
    call += 1;
    const vessels = call === 1 ? [firstVessel] : [replacementVessel];
    const collectedAt = call === 1 ? "2026-01-02T12:00:00.000Z" : "2026-01-02T12:01:00.000Z";
    return route.fulfill({ contentType: "application/json", body: JSON.stringify(success(vessels, collectedAt)) });
  });
  await installTilesAndOpen(page);
  await requestSnapshot(page);
  const selectedMarker = page.locator('.leaflet-marker-icon[data-vessel-id="123456789"]');
  await expect(selectedMarker).toBeVisible();
  await selectedMarker.click();
  const card = page.getByRole("region", { name: "Данные судна" });
  await expect(card).toContainText("51.00000, 1.45000");
  await requestSnapshot(page);
  await expect(card).toContainText("51.01000, 1.46000");
  await expect(card).toContainText("03:05:06 UTC");

  call = 0;
  await page.route("/api/snapshot", (route) => route.fulfill({
    contentType: "application/json",
    body: JSON.stringify(success([{ ...firstVessel, id: "987654321" }], "2026-01-02T12:02:00.000Z")),
  }));
  await requestSnapshot(page);
  await expect(card).toHaveCount(0);
});

test("snapshot UI renders null speed and course as unavailable with a neutral marker", async ({ page }) => {
  const vessel = { ...firstVessel, speedKnots: null, courseDeg: null };
  await page.route("/api/snapshot", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify(success([vessel], "2026-01-02T12:00:00.000Z")) }));
  await installTilesAndOpen(page);
  await requestSnapshot(page);
  const marker = page.locator('.leaflet-marker-icon[data-vessel-id="123456789"]');
  await expect(marker).toHaveAttribute("data-icon", "neutral");
  await marker.click();
  const card = page.getByRole("region", { name: "Данные судна" });
  await expect(card).toContainText("Скорость: Нет данных");
  await expect(card).toContainText("Курс: Нет данных");
});

test("snapshot UI appends the truncation suffix to the source label", async ({ page }) => {
  await page.route("/api/snapshot", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify(success([firstVessel], "2026-01-02T12:00:00.000Z", true)) }));
  await installTilesAndOpen(page);
  await requestSnapshot(page);
  await expect(page.getByTestId("data-source")).toHaveText("AISStream · снимок за 15 с · получен 12:00:00 UTC · судов: 1 · выборка неполная · остановлено на лимите 100");
});

test("snapshot UI does not recenter the map on a second non-empty snapshot", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-01-02T03:04:00.000Z") });
  let call = 0;
  await page.route("/api/snapshot", (route) => {
    call += 1;
    return route.fulfill({ contentType: "application/json", body: JSON.stringify(success([call === 1 ? firstVessel : replacementVessel], call === 1 ? "2026-01-02T12:00:00.000Z" : "2026-01-02T12:01:00.000Z")) });
  });
  await installTilesAndOpen(page);
  await requestSnapshot(page);
  const map = page.locator(".sea-map");
  const bounds = await map.boundingBox();
  if (!bounds) throw new Error("Map has no bounding box");
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width / 2 + 80, bounds.y + bounds.height / 2 + 45);
  await page.mouse.up();
  await page.clock.runFor(500);
  const pane = page.locator(".leaflet-map-pane");
  const movedPane = await pane.getAttribute("style");
  await requestSnapshot(page);
  await expect(page.getByTestId("attempt-result")).toHaveText("Попытка 12:01:00 UTC: получено судов: 1");
  expect(await pane.getAttribute("style")).toBe(movedPane);
});

test("snapshot UI handles a response without a parseable body without replacing displayed data", async ({ page }) => {
  let call = 0;
  await page.route("/api/snapshot", (route) => {
    call += 1;
    return call === 1
      ? route.fulfill({ contentType: "application/json", body: JSON.stringify(success([firstVessel], "2026-01-02T12:00:00.000Z")) })
      : route.fulfill({ status: 502, body: "" });
  });
  await installTilesAndOpen(page);
  await requestSnapshot(page);
  await requestSnapshot(page);
  await expect(page.getByTestId("attempt-result")).toHaveText("Попытка: не удалось получить данные: Нет ответа сервера");
  await expect(page.getByTestId("data-source")).toContainText("получен 12:00:00 UTC");
  await expect(page.locator(".leaflet-marker-icon[data-vessel-id]")).toHaveCount(1);
});

test("snapshot UI keeps the reload hint visible", async ({ page }) => {
  await installTilesAndOpen(page);
  await expect(page.getByText("После обновления страницы снова показываются демонстрационные данные")).toBeVisible();
});

test("snapshot UI preserves the demo dataset and movement on error", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-01-02T03:04:00.000Z") });
  await page.route("/api/snapshot", (route) => route.fulfill({
    status: 502,
    contentType: "application/json",
    body: JSON.stringify({ ok: false, attemptedAt: "2026-01-02T03:04:10.000Z", error: { code: "synthetic_error", message: "Synthetic failure" } }),
  }));
  await installTilesAndOpen(page);
  const markers = page.locator(".leaflet-marker-icon[data-vessel-id]");
  await expect(markers).toHaveCount(3);
  const demoMarker = page.locator('.leaflet-marker-icon[data-vessel-id="demo-1"]');
  const before = await demoMarker.boundingBox();
  await requestSnapshot(page);
  await expect(page.getByTestId("attempt-result")).toHaveText("Попытка 03:04:10 UTC: не удалось получить данные: Synthetic failure");
  await expect(page.getByTestId("data-source")).toHaveText("Демонстрационные данные");
  await expect(markers).toHaveCount(3);
  await page.clock.runFor(2_000);
  const after = await demoMarker.boundingBox();
  expect({ x: after?.x, y: after?.y }).not.toEqual({ x: before?.x, y: before?.y });
});

test("snapshot UI preserves the displayed demo dataset and source label on an empty response", async ({ page }) => {
  await page.route("/api/snapshot", (route) => route.fulfill({
    contentType: "application/json",
    body: JSON.stringify({ ok: true, vessels: [], collectedAt: "2026-01-02T03:04:10.000Z", count: 0, truncated: false, reason: "window_elapsed" }),
  }));
  await installTilesAndOpen(page);
  const markers = page.locator(".leaflet-marker-icon[data-vessel-id]");
  await expect(markers).toHaveCount(3);
  await requestSnapshot(page);
  await expect(markers).toHaveCount(3);
  await expect(page.getByTestId("data-source")).toHaveText("Демонстрационные данные");
  await expect(page.getByTestId("attempt-result")).toHaveText("Попытка 03:04:10 UTC: за время сбора позиции не получены");
});

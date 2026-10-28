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

import type { Map as MapLibreMap } from "maplibre-gl";
import { drawnRoute, expect, pickLocation, test } from "./fixtures";

const offshoreName = "Anacortes (offshore approach)";

test("the Anacortes location dot identifies the offshore approach", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("checkbox", { name: /Show all .* locations/ }).check();

  // Wait for the dot to be clickable at the chart-checked endpoint.
  const dot = await page.waitForFunction(() => {
    const map = (window as Window & { __navPlannerMap?: MapLibreMap }).__navPlannerMap;
    const layer = "all-locations-circles";
    if (!map?.getLayer(layer)) return undefined;
    const point = map.project([-122.593, 48.512]);
    const features = map.queryRenderedFeatures(point, { layers: [layer] });
    return features.some((feature) => feature.properties.slug === "anacortes")
      ? { x: point.x, y: point.y }
      : undefined;
  });
  await page.locator(".maplibregl-canvas").click({ position: await dot.jsonValue() });
  await expect(page.locator(".maplibregl-popup-content")).toContainText(offshoreName);
});

for (const [start, destination, startLabel, nightLabel] of [
  ["Anacortes", "Bellingham", offshoreName, "Bellingham"],
  ["Bellingham", "Anacortes", "Bellingham", offshoreName],
] as const) {
  test(`map markers identify the endpoints from ${start} to ${destination}`, async ({ page }) => {
    await page.goto("/");
    await pickLocation(page, "Start", start);
    await pickLocation(page, "Destination", destination);
    await expect.poll(async () => (await drawnRoute(page))[0]?.approximate).toBe(false);

    const markers = page.locator(".maplibregl-marker");
    const popup = page.locator(".maplibregl-popup-content");
    await expect(markers).toHaveCount(2);
    await markers.first().click();
    await expect(popup).toContainText(`Start — ${startLabel}`);
    await markers.last().click();
    await expect(popup).toContainText(`Night 1 — ${nightLabel}`);
  });
}

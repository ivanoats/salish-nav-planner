import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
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

test("stops that share one position can each be selected", async ({ page }) => {
  await page.goto("/");
  // The test dataset has no shared position, so stack two of its stops.
  const spot = await page.waitForFunction(() => {
    const map = (window as Window & { __navPlannerMap?: MapLibreMap }).__navPlannerMap;
    const source = map?.getSource<GeoJSONSource>("all-locations");
    // Wait for the app's own stops first, or they would replace these.
    if (!map || !source || !map.queryRenderedFeatures(undefined, { layers: ["all-locations-circles"] }).length) {
      return undefined;
    }
    const coordinates = [-122.5085, 48.752];
    const names = { bellingham: "Bellingham", deer_harbor: "Deer Harbor" };
    source.setData({
      type: "FeatureCollection",
      features: Object.entries(names).map(([slug, name]) => ({
        type: "Feature",
        properties: { slug, name, symbol: "pin" },
        geometry: { type: "Point", coordinates },
      })),
    });
    map.jumpTo({ center: [-122.5085, 48.752], zoom: 13 });
    const { x, y } = map.project([-122.5085, 48.752]);
    return { x, y };
  });
  await page.waitForFunction(() => {
    const map = (window as Window & { __navPlannerMap?: MapLibreMap }).__navPlannerMap;
    const names = map?.queryRenderedFeatures(undefined, { layers: ["all-locations-circles"] })
      .map((feature) => feature.properties.name);
    return names?.length === 2 && names.includes("Bellingham") && names.includes("Deer Harbor");
  });
  await page.locator(".maplibregl-canvas").click({ position: await spot.jsonValue() });
  await expect(page.getByRole("group", { name: "Deer Harbor" })).toBeVisible();
  await page.getByRole("group", { name: "Bellingham" }).getByRole("button", { name: "Set start" }).click();
  await expect(page.getByRole("combobox", { name: "Start", exact: true })).toHaveValue("Bellingham");
});

import type { Page } from "@playwright/test";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import { drawnRoute, expect, pickLocation, style, styleUrl, test } from "./fixtures";

const selector = (page: Page) => page.getByRole("combobox", { name: "Basemap" });
const snapshot = (page: Page) => page.evaluate(async () => {
  const map = (window as Window & { __navPlannerMap?: MapLibreMap }).__navPlannerMap;
  const route = map?.getSource<GeoJSONSource>("planned-route");
  const dots = map?.getSource<GeoJSONSource>("all-locations");
  if (!map || !route || !dots) return null;
  const locations = await dots.getData();
  return {
    layers: map.getStyle().layers.map(({ id }) => id),
    center: map.getCenter().toArray(),
    zoom: map.getZoom(),
    route: await route.getData(),
    locations: locations.type === "FeatureCollection" ? locations.features.length : 0,
    visibility: map.getLayoutProperty("all-locations-circles", "visibility"),
  };
});

test("Seamap loads by default and switching preserves the plotted trip and viewport", async ({ page, pageErrors }) => {
  let osmRequests = 0;
  page.on("request", (request) => {
    if (request.url().startsWith("https://tile.openstreetmap.org/")) osmRequests++;
  });
  let requests = 0;
  await page.route(styleUrl, (route) => {
    requests++;
    return route.fulfill({ json: style });
  });
  await page.goto("/");
  await pickLocation(page, "Start", "Anacortes");
  await pickLocation(page, "Destination", "Bellingham");
  await expect.poll(async () => (await drawnRoute(page))[0]?.approximate).toBe(false);
  await page.getByRole("checkbox", { name: /Show all .* locations/ }).check();
  await expect.poll(() => snapshot(page)).toMatchObject({ visibility: "visible" });
  await expect.poll(async () => (await snapshot(page))?.locations).toBeGreaterThan(0);
  await page.evaluate(() => {
    const map = (window as Window & { __navPlannerMap?: MapLibreMap }).__navPlannerMap;
    map?.jumpTo({ center: [-122.58, 48.61], zoom: 9 });
  });
  const before = await snapshot(page);
  expect(before?.layers).toEqual([
    "water", "seamarks", "all-locations-circles", "planned-route", "planned-route-approximate",
  ]);
  await expect(selector(page)).toHaveValue("seamap");
  expect(requests).toBe(1);
  expect(osmRequests).toBe(0);
  await expect(page.locator(".maplibregl-ctrl-attrib")).toContainText("Test provider");
  await expect(page.getByRole("link", { name: "© Open Waters: Seamap" }))
    .toHaveAttribute("href", "https://openwaters.io/charts/seamap/");
  await expect(page.getByRole("link", { name: "ODbL" }))
    .toHaveAttribute("href", "https://opendatacommons.org/licenses/odbl/1-0/");
  await expect(page.getByText("Approximate depths. Not for navigation.")).toBeVisible();
  await expect(page.locator(".maplibregl-marker")).toHaveCount(2);

  await selector(page).selectOption("osm");
  await expect.poll(() => snapshot(page)).toEqual({
    ...before,
    layers: ["basemap", "all-locations-circles", "planned-route", "planned-route-approximate"],
  });
  await expect.poll(() => osmRequests).toBeGreaterThan(0);
  await expect(page.getByRole("link", { name: "ODbL" })).toHaveCount(0);
  await expect(page.locator(".maplibregl-ctrl-attrib")).not.toContainText("Test provider");
  await selector(page).selectOption("seamap");
  await expect.poll(() => snapshot(page)).toEqual(before);
  expect(requests).toBe(2);
  expect(pageErrors).toEqual([]);
});

test("a failed Seamap request leaves OpenStreetMap available and can be retried", async ({ page }) => {
  await page.route(styleUrl, (route) => route.fulfill({ status: 503 }), { times: 1 });
  await page.goto("/");
  await expect(page.getByRole("alert").filter({ hasText: "Seamap unavailable" }))
    .toHaveText("Seamap unavailable. Using OpenStreetMap.");
  await expect(selector(page)).toHaveValue("osm");
  await expect.poll(async () => (await snapshot(page))?.layers[0]).toBe("basemap");

  await page.route(styleUrl, (route) => route.fulfill({ json: style }));
  await selector(page).selectOption("seamap");
  await expect.poll(async () => (await snapshot(page))?.layers[0]).toBe("water");
  await expect(page.getByText(/Seamap unavailable/)).toHaveCount(0);
});

test("switching back cancels a pending style request", async ({ page }) => {
  const { promise, resolve } = Promise.withResolvers<void>();
  await page.route(styleUrl, async (route) => {
    await promise;
    await route.fulfill({ json: style });
  });
  const requested = page.waitForRequest(styleUrl);
  const cancelled = page.waitForEvent("requestfailed", (request) => request.url() === styleUrl);
  try {
    await page.goto("/");
    await requested;
    await expect(page.getByText("Loading Seamap…")).toBeVisible();
    await selector(page).selectOption("osm");
    await expect(page.getByText("Loading Seamap…")).toHaveCount(0);
  } finally {
    resolve();
  }
  await cancelled;
  await expect.poll(async () => (await snapshot(page))?.layers[0]).toBe("basemap");
  await expect(page.getByText(/Seamap unavailable/)).toHaveCount(0);
});

test("Seamap works without AbortSignal.any or AbortSignal.timeout", async ({ page, pageErrors }) => {
  await page.addInitScript(() => {
    Reflect.deleteProperty(AbortSignal, "any");
    Reflect.deleteProperty(AbortSignal, "timeout");
  });
  await page.route(styleUrl, (route) => route.fulfill({ json: style }));
  await page.goto("/");
  await expect.poll(async () => (await snapshot(page))?.layers[0]).toBe("water");
  expect(pageErrors).toEqual([]);
});

test("a style rejected by MapLibre falls back to OpenStreetMap", async ({ page }) => {
  await page.route(styleUrl, (route) => route.fulfill({
    json: { ...style, layers: [{ id: "broken", type: "circle", source: "missing" }] },
  }));
  await page.goto("/");
  await expect(page.getByText("Seamap unavailable. Using OpenStreetMap.")).toBeVisible();
  await expect(selector(page)).toHaveValue("osm");
  await expect.poll(async () => (await snapshot(page))?.layers[0]).toBe("basemap");
});

test("a failed provider source warns without switching basemaps", async ({ page }) => {
  const tileJson = "https://tiles.openwaters.io/seamap/test.json";
  await page.route(tileJson, (route) => route.fulfill({ status: 503 }));
  await page.route(styleUrl, (route) => route.fulfill({
    json: {
      ...style,
      sources: { seamap: { type: "raster", url: tileJson } },
      layers: [style.layers[0], { id: "depths", type: "raster", source: "seamap" }],
    },
  }));
  await page.goto("/");
  const warning = page.getByRole("alert").filter({ hasText: "Some Seamap data failed to load." });
  await expect(warning).toBeVisible();
  await expect(selector(page)).toHaveValue("seamap");
  await expect.poll(async () => (await snapshot(page))?.layers[0]).toBe("water");
  await selector(page).selectOption("osm");
  await expect(warning).toHaveCount(0);
});

test("a stalled Seamap request times out and shows the fallback", async ({ page }) => {
  const { promise, resolve } = Promise.withResolvers<void>();
  await page.clock.install();
  await page.route(styleUrl, async (route) => {
    await promise;
    await route.fulfill({ json: style });
  });
  const requested = page.waitForRequest(styleUrl);
  try {
    await page.goto("/");
    await requested;
    await page.clock.fastForward(12000);
    await expect(page.getByText("Seamap unavailable. Using OpenStreetMap.")).toBeVisible();
  } finally {
    resolve();
  }
  await expect(selector(page)).toHaveValue("osm");
  await expect.poll(async () => (await snapshot(page))?.layers[0]).toBe("basemap");
});

test("a failed Seamap sprite warns without switching basemaps", async ({ page }) => {
  await page.route("https://tiles.openwaters.io/missing-sprite**", (route) => route.fulfill({ status: 404 }));
  await page.route(styleUrl, (route) => route.fulfill({
    json: { ...style, sprite: "https://tiles.openwaters.io/missing-sprite" },
  }));
  await page.goto("/");
  await expect(page.getByRole("alert").filter({ hasText: "Some Seamap data failed to load." })).toBeVisible();
  await expect(selector(page)).toHaveValue("seamap");
});

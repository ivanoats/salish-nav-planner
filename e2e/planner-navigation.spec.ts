import type { Map as MapLibreMap } from "maplibre-gl";
import { expect, pickLocation, test } from "./fixtures";

test("an itinerary survives the About and sources links", async ({ page, pageErrors }) => {
  await page.goto("/");
  await pickLocation(page, "Start", "Anacortes");
  await pickLocation(page, "Destination", "Bellingham");
  await expect(page).toHaveURL(/s=anacortes.bellingham/);
  const url = page.url();

  for (const link of ["About", "Data sources"]) {
    await page.getByRole("link", { name: link }).click();
    await expect(page.getByRole("heading", { name: "Read the map" })).toBeVisible();
    if (link === "Data sources") await expect(page.locator("#sources")).toBeInViewport();
    await page.getByRole("navigation").getByRole("link", { name: "Planner" }).click();
    await expect(page).toHaveURL(url);
    await expect(page.getByRole("combobox", { name: "Start", exact: true })).toHaveValue("Anacortes");
    await expect(page.getByRole("combobox", { name: "Destination" })).toHaveValue("Bellingham");
  }
  expect(pageErrors).toEqual([]);
});

test("the phone layout opens on the map and both stop fields", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await expect(page.locator(".maplibregl-canvas")).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("combobox", { name: "Destination" })).toBeInViewport({ ratio: 1 });
  for (const path of ["/", "/about"]) {
    await page.setViewportSize({ width: 320, height: 680 });
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(320);
  }
});

test("locations expand, set a start and hide together", async ({ page, pageErrors }) => {
  const missingSymbols: string[] = [];
  page.on("console", (message) => {
    if (message.text().includes('Image "planner-stop-')) missingSymbols.push(message.text());
  });
  await page.goto("/");
  const toggle = page.getByRole("checkbox", { name: /Show all .* locations/ });
  await expect(toggle).toBeChecked();
  const canvas = page.locator(".maplibregl-canvas");
  const point = async (kind: "cluster" | "pin") => {
    const handle = await page.waitForFunction((kind) => {
      const map = (window as Window & { __navPlannerMap?: MapLibreMap }).__navPlannerMap;
      if (!map?.getLayer("all-locations-circles") || map.isMoving()) return;
      const layer = { layers: ["all-locations-circles"] };
      const canvas = map.getCanvas();
      const bounds = canvas.getBoundingClientRect();
      for (const feature of map.queryRenderedFeatures(undefined, layer)) {
        if (feature.geometry.type !== "Point" || Boolean(feature.properties.cluster) !== (kind === "cluster")) continue;
        const [lon, lat] = feature.geometry.coordinates;
        if (lon === undefined || lat === undefined) continue;
        const point = map.project([lon, lat]);
        // MapLibre returns partially visible icons even when their centres
        // fall outside the canvas. Skip clipped, covered and stacked targets.
        const { x, y } = point;
        if (document.elementFromPoint(bounds.left + x, bounds.top + y) !== canvas) continue;
        if (map.queryRenderedFeatures(point, layer).length !== 1) continue;
        return { x, y, zoom: map.getZoom() };
      }
      return undefined;
    }, kind);
    const result = await handle.jsonValue();
    if (!result) throw new Error("Missing marker");
    return result;
  };
  // At regional scale the small test dataset also has nearby stops.
  await page.waitForFunction(() => {
    const map = (window as Window & { __navPlannerMap?: MapLibreMap }).__navPlannerMap;
    if (!map?.getLayer("all-locations-circles")) return false;
    map.jumpTo({ zoom: 6 });
    return true;
  });
  const group = await point("cluster");
  await canvas.click({ position: group });
  await expect.poll(() => page.evaluate(() =>
    (window as Window & { __navPlannerMap?: MapLibreMap }).__navPlannerMap?.getZoom()
  )).toBeGreaterThan(group.zoom);
  await canvas.click({ position: await point("pin") });
  await page.getByRole("button", { name: "Set start" }).click();
  await expect(page.getByRole("combobox", { name: "Start", exact: true })).not.toHaveValue("");
  await expect(page.locator(".maplibregl-marker")).toHaveCount(1);
  await toggle.uncheck();
  await expect.poll(() => page.evaluate(() =>
    (window as Window & { __navPlannerMap?: MapLibreMap }).__navPlannerMap
      ?.queryRenderedFeatures(undefined, { layers: ["all-locations-circles"] }).length
  )).toBe(0);
  await expect(page.locator(".maplibregl-marker")).toHaveCount(1);
  expect(missingSymbols).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test("Back from About restores the trip, and Planner returns to the latest one", async ({ page, pageErrors }) => {
  await page.goto("/");
  await pickLocation(page, "Start", "Anacortes");
  await pickLocation(page, "Destination", "Port Townsend");
  await expect(page).toHaveURL(/s=anacortes.port_townsend/);
  const destination = page.getByRole("combobox", { name: "Destination" });
  const about = page.getByRole("heading", { name: "Read the map" });

  await page.getByRole("link", { name: "About" }).click();
  await expect(about).toBeVisible();
  await page.goBack();
  await expect(destination).toHaveValue("Port Townsend");
  await expect(page.locator(".maplibregl-marker")).toHaveCount(2);

  await pickLocation(page, "Destination", "Bellingham");
  await expect(page).toHaveURL(/s=anacortes.bellingham/);
  await page.goForward();
  await expect(about).toBeVisible();
  await page.getByRole("navigation").getByRole("link", { name: "Planner" }).click();
  await expect(page).toHaveURL(/s=anacortes.bellingham/);
  await expect(destination).toHaveValue("Bellingham");
  expect(pageErrors).toEqual([]);
});

test("View itinerary moves focus without adding a history entry", async ({ page }) => {
  await page.goto("/");
  await pickLocation(page, "Start", "Anacortes");
  await pickLocation(page, "Destination", "Bellingham");
  await expect(page).toHaveURL(/s=anacortes.bellingham/);
  const [url, entries] = [page.url(), await page.evaluate(() => history.length)];
  await page.getByRole("link", { name: "View itinerary" }).click();
  const heading = page.getByRole("heading", { name: "Itinerary", exact: true });
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport();
  expect(page.url()).toBe(url);
  expect(await page.evaluate(() => history.length)).toBe(entries);
});

test("a phone on its side keeps a usable map", async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/");
  const box = await page.locator(".maplibregl-canvas").boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(270);
  expect(box?.width).toBeGreaterThan(800);
  await page.getByRole("combobox", { name: "Destination" }).scrollIntoViewIfNeeded();
  await expect(page.getByRole("combobox", { name: "Destination" })).toBeInViewport();
});

test("the footer credits CHS and links to the full notice", async ({ page, pageErrors }) => {
  await page.goto("/");
  await page.getByRole("contentinfo").getByRole("link", { name: "Contains CHS data" }).click();
  const notice = page.locator("#chs-notice");
  await expect(notice).toBeInViewport();
  await expect(notice).toContainText("does not meet the requirements of the Navigation Safety Regulations, 2020");
  await expect(notice.getByRole("link", { name: /Open Government Licence/ })).toHaveAttribute(
    "href", "https://open.canada.ca/en/open-government-licence-canada"
  );
  expect(pageErrors).toEqual([]);
});

for (const [width, height] of [[390, 844], [1024, 768], [1440, 900], [3440, 1300]] as const) {
  test(`the About photo, name and ferry stay aligned at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/about");
    await expect(page.getByRole("heading", { level: 1, name: "Salish Sea Nav Planner" })).toBeVisible();
    const layers = await page.locator(".hero-scene :is(img, svg)").evaluateAll((elements) =>
      elements.map((element) => element.getBoundingClientRect().toJSON()));
    expect(layers).toHaveLength(3);
    expect(layers[1]).toEqual(layers[0]);
    expect(layers[2]).toEqual(layers[0]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await expect(page.getByRole("link", { name: "Plan a trip" })).toBeInViewport({ ratio: 1 });
  });
}

test("the sailboat on About links to the planner, even on a narrow phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 680 });
  await page.goto("/about");
  await page.locator(".brand svg").click();
  await expect(page).toHaveURL("/");
});

test("Plan a trip on About returns to the current trip", async ({ page }) => {
  await page.goto("/");
  await pickLocation(page, "Start", "Anacortes");
  await pickLocation(page, "Destination", "Bellingham");
  await expect(page).toHaveURL(/s=anacortes.bellingham/);
  const url = page.url();
  await page.getByRole("link", { name: "About" }).click();
  await page.getByRole("link", { name: "Plan a trip" }).click();
  await expect(page).toHaveURL(url);
});

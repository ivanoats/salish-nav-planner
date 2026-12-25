import { readFile } from "node:fs/promises";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import { dayItems, expect, pickLocation, test } from "./fixtures";

test("downloads the current multi-day itinerary and every displayed mesh vertex", async ({ page }) => {
  const { promise: meshDelay, resolve: finishMeshRequest } = Promise.withResolvers<void>();
  await page.route("**/data/salish-mesh.json", async (route) => {
    await meshDelay;
    await route.continue();
  });
  await page.goto("/");
  const downloadButton = page.getByRole("button", { name: "Download GPX" });
  await expect(downloadButton).toBeDisabled();
  await expect(page.getByText("Choose a start and destination to download GPX.")).toBeVisible();

  try {
    await page.getByRole("button", { name: "2", exact: true }).click();
    await pickLocation(page, "Start", "Anacortes");
    await pickLocation(page, "Day 1 destination", "Bellingham");
    await expect(downloadButton).toBeDisabled();
    await expect(page.getByText("Day 1: Route geometry is loading.")).toBeVisible();
    await pickLocation(page, "End at (optional)", "Deer Harbor");
  } finally {
    finishMeshRequest();
  }
  await expect(downloadButton).toBeEnabled();

  await pickLocation(page, "End at (optional)", "Anacortes");
  await expect(dayItems(page).nth(1)).toContainText("Bellingham → Anacortes (offshore approach)");
  const downloadPromise = page.waitForEvent("download");
  await downloadButton.click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("salish-sea-itinerary.gpx");
  const xml = new TextDecoder("utf-8", { fatal: true }).decode(await readFile(await download.path()));

  const exported = await page.evaluate((source) => {
    const doc = new DOMParser().parseFromString(source, "application/xml");
    const ns = "http://www.topografix.com/GPX/1/1";
    return Array.from(doc.getElementsByTagNameNS(ns, "rte"), (route) => {
      const points = Array.from(route.getElementsByTagNameNS(ns, "rtept"));
      return {
        name: route.firstElementChild?.textContent,
        start: points[0]?.textContent,
        end: points.at(-1)?.textContent,
        coordinates: points.map((point) => [
          Number(point.getAttribute("lon")), Number(point.getAttribute("lat")),
        ]),
      };
    });
  }, xml);

  expect(exported.map(({ name, start, end }) => ({ name, start, end }))).toEqual([
    { name: "Day 1: Anacortes (offshore approach) → Bellingham", start: "Anacortes (offshore approach)", end: "Bellingham" },
    { name: "Day 2: Bellingham → Anacortes (offshore approach)", start: "Bellingham", end: "Anacortes (offshore approach)" },
  ]);
  expect(exported.every(({ coordinates }) => coordinates.length > 2)).toBe(true);
  expect(exported[1]?.coordinates).toEqual(exported[0]?.coordinates.toReversed());
  await expect.poll(() => page.evaluate(async () => {
    const map = (window as Window & { __navPlannerMap?: MapLibreMap }).__navPlannerMap;
    const data = await map?.getSource<GeoJSONSource>("planned-route")?.getData();
    if (data?.type !== "FeatureCollection") return [];
    return data.features.map((feature) =>
      feature.geometry.type === "LineString" ? feature.geometry.coordinates : []
    );
  })).toEqual(exported.map(({ coordinates }) => coordinates));
});

test("blocks approximate and unreachable itineraries", async ({ page }) => {
  const downloads: string[] = [];
  page.on("download", (download) => downloads.push(download.suggestedFilename()));
  await page.route("**/data/salish-mesh.json", (route) =>
    route.fulfill({ json: { type: "FeatureCollection", features: [] } })
  );
  await page.goto("/");
  const downloadButton = page.getByRole("button", { name: "Download GPX" });
  await pickLocation(page, "Start", "Anacortes");
  await pickLocation(page, "Destination", "Deer Harbor");
  await expect(page.getByText("Day 1: Route geometry is approximate.")).toBeVisible();
  await expect(downloadButton).toBeDisabled();

  // The synthetic graph intentionally has no edges to Friday Harbor.
  await pickLocation(page, "Destination", "Friday Harbor");
  await expect(page.getByText("Day 1: Destination is unreachable.")).toBeVisible();
  await expect(downloadButton).toBeDisabled();
  expect(downloads).toEqual([]);
});

test("downloads the Swinomish bends between the two planning positions", async ({ page }) => {
  await page.goto("/");
  await pickLocation(page, "Start", "La Conner");
  await pickLocation(page, "Destination", "Oak Harbor");
  const day = dayItems(page).first();
  await expect(day).toContainText("Rainbow Bridge, La Conner · 75 ft · clears");
  await expect(day).toContainText("Check depth at the south entrance");
  await expect(day).toContainText("1.8–3.6 m over 29 m");
  await expect(day).toContainText("March 2026 USACE");
  await expect(day).toContainText("Shoaling can change depths");
  await expect(day).toContainText("Swinomish Channel · south entrance");
  await expect(day).toContainText("Current timing is approximate");
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download GPX" }).click();
  const xml = await readFile(await (await pending).path(), "utf8");
  const points = await page.evaluate((source) => {
    const doc = new DOMParser().parseFromString(source, "application/xml");
    return Array.from(doc.getElementsByTagName("rtept"), (point) => [
      Number(point.getAttribute("lon")), Number(point.getAttribute("lat")),
    ]);
  }, xml);
  expect(points).toHaveLength(34);
  expect(points[0]).toEqual([-122.4969, 48.40072]);
  expect(points[18]).toEqual([-122.55462, 48.36163]);
  expect(points.at(-1)).toEqual([-122.6495, 48.277]);
});

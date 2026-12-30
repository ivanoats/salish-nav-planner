// @vitest-environment node
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, assert, expect, it, vi } from "vitest";
import { loadDataset } from "@/adapters/inbound/next/load-dataset";
import { buildMeshGraph, type MeshFeatureCollection } from "@ivanoats/water-routing";
import type { LonLat } from "@/domain/route-line";
import { buildGpxExport } from "../gpx-export";
import { resolveRouteTrack } from "../resolve-route-track";
import { buildRouteGraph, findRoute } from "../route-graph";

const charts = {
  land: "US5WA1KR-land",
  structures: "US5SEARI-structures",
  depths: "anacortes-bellingham-depths",
};
const meshData: MeshFeatureCollection = JSON.parse(readFileSync("public/data/salish-mesh.json", "utf8"));
const offshore: LonLat = [-122.593, 48.512];
const bellinghamApproach: LonLat = [-122.5085, 48.752];
const offshoreName = "Anacortes (offshore approach)";

// Check continuous segments, including those whose endpoints are both in water.
function chartMatches(layer: keyof typeof charts, ...lines: (readonly LonLat[])[]): string[] {
  const file = join(import.meta.dirname, "fixtures", charts[layer] + ".geojson");
  const parts = lines.map((line) => "(" + line.map(([lon, lat]) => `${lon} ${lat}`).join(", ") + ")");
  const track = `GeomFromText('MULTILINESTRING(${parts.join(", ")})', 4326)`;
  // Require positive coverage by the reviewed depth mask. Missing chart data
  // would otherwise pass a test that only excludes the four known shoals.
  const predicate = layer === "depths"
    ? `(minMetres = 2.1336 AND ST_Covers(geometry, ${track}))
       OR (DRVAL2 < 2.1336 AND ST_Intersects(geometry, ${track}))`
    : `ST_Intersects(geometry, ${track})`;
  const field = layer === "depths" ? "COALESCE(LNAM, 'coverage')" : "LNAM";
  const sql = `SELECT ${field} AS match_id FROM ${layer} WHERE ${predicate} ORDER BY match_id`;
  const result = execFileSync("ogr2ogr", [
    "-f", "GeoJSON", "/vsistdout/", file, "-dialect", "SQLite", "-sql", sql,
  ], { encoding: "utf8" });
  const features: { properties: { match_id: string } }[] = JSON.parse(result).features;
  return features.map((feature) => feature.properties.match_id);
}

it("detects the shortcut from open water to the old inner-harbour position", () => {
  expect(chartMatches("land", [[-122.50107, 48.75088], [-122.49827, 48.75386]]))
    .toEqual(["022649F22C0EA1ED"]);
});

it("detects the breakwater and both submerged piers on the original Cap Sante segments", () => {
  const oldTurn: LonLat = [-122.60329, 48.51085];
  expect(chartMatches("structures", [[-122.60556, 48.51229], oldTurn]))
    .toEqual(["02260969EBC5BCA6"]);
  expect(chartMatches("structures", [oldTurn, [-122.59534, 48.50654]]))
    .toEqual(["02261883B686BCA6", "022679801260BCA6"]);
});

it("keeps every Anacortes spur and connecting edge clear of the three structures", () => {
  const lines = meshData.features.flatMap(({ properties, geometry }) => {
    const connects = [properties.slug, properties.from, properties.to].includes("anacortes");
    return connects && geometry.type === "LineString" ? [geometry.coordinates] : [];
  });
  expect(lines.length).toBeGreaterThan(1);
  expect(chartMatches("structures", ...lines)).toEqual([]);
});

it("detects the original Padilla Bay shoals and drying area between the two approaches", () => {
  const original: LonLat[] = [
    offshore, [-122.59307, 48.51229], [-122.53514, 48.51444], [-122.53514, 48.53888],
    [-122.54309, 48.54822], [-122.56922, 48.57122], [-122.56808, 48.59421],
  ];
  expect(chartMatches("depths", original)).toEqual([
    "02260384B17ABCA6", "0226371E44D8BCA6", "0226B95E1B62A2D0", "0226E5EC9D01A2D0",
  ]);
});

it("rejects a straight shortcut even when both endpoints have depth coverage", () => {
  expect(chartMatches("depths", [offshore, bellinghamApproach])).toEqual([]);
});

it("requires charted depth along both edges sharing the Bellingham approach", () => {
  const edges = meshData.features.flatMap(({ properties, geometry }) => {
    const pair = [properties.from, properties.to];
    return geometry.type === "LineString" && properties.kind === "edge" &&
      pair.includes("anacortes") && (pair.includes("bellingham") || pair.includes("squalicum"))
      ? [geometry.coordinates] : [];
  });
  expect(edges).toHaveLength(2);
  expect(chartMatches("depths", ...edges)).toEqual(["coverage"]);
});

afterEach(() => vi.unstubAllEnvs());

it.each([
  ["anacortes", "bellingham"],
  ["bellingham", "anacortes"],
])("exports %s to %s with the reviewed approaches", async (fromSlug, toSlug) => {
  vi.stubEnv("SCRAPED_DATA_DIR", "e2e/fixtures/dataset");
  const data = await loadDataset();
  const graph = buildRouteGraph(data.edges, data);
  const places = new Map(data.locations.map((place) => [place.slug, place]));
  const route = findRoute(graph, fromSlug, toSlug, 50);
  assert.isNotNull(route);
  const track = resolveRouteTrack(route, places, data.waypoints, data.passes, data.obstructions, buildMeshGraph(meshData));
  const day = { dayNumber: 1, fromSlug, toSlug, source: "manual" as const, route: track };
  const gpx = buildGpxExport([day], places, "ready");
  if (gpx.status !== "ready") throw new Error(gpx.reason);
  const [exported] = gpx.routes;
  assert.isDefined(exported);
  const points = exported.points.map((point) => point.coordinates);
  expect(chartMatches("land", points)).toEqual([]);
  expect(chartMatches("structures", points)).toEqual([]);
  expect(chartMatches("depths", points)).toEqual(["coverage"]);
  const ends = [exported.points[0], exported.points.at(-1)];
  if (fromSlug === "bellingham") ends.reverse();
  expect(ends).toEqual([
    { coordinates: offshore, name: offshoreName },
    { coordinates: bellinghamApproach, name: "Bellingham" },
  ]);
  for (const slug of ["bellingham", "squalicum"]) {
    expect(places.get(slug)).toMatchObject({ lon: bellinghamApproach[0], lat: bellinghamApproach[1] });
  }
});

// @vitest-environment node
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, assert, expect, it, vi } from "vitest";
import { loadDataset } from "@/adapters/inbound/next/load-dataset";
import { buildMeshGraph, type MeshFeatureCollection } from "@/domain/mesh-route";
import type { LonLat } from "@/domain/route-line";
import { buildGpxExport } from "../gpx-export";
import { resolveRouteTrack } from "../resolve-route-track";
import { buildRouteGraph, findRoute } from "../route-graph";

const charts = { land: "US5WA1KR-land", structures: "US5SEARI-structures" };
const meshData: MeshFeatureCollection = JSON.parse(readFileSync("public/data/salish-mesh.json", "utf8"));
const offshore: LonLat = [-122.593, 48.512];
const bellinghamApproach: LonLat = [-122.5085, 48.752];
const offshoreName = "Anacortes (offshore approach)";

// Check continuous segments, including those whose endpoints are both in water.
function intersectedIds(layer: keyof typeof charts, ...lines: (readonly LonLat[])[]): string[] {
  const file = join(import.meta.dirname, "fixtures", charts[layer] + ".geojson");
  const parts = lines.map((line) => "(" + line.map(([lon, lat]) => `${lon} ${lat}`).join(", ") + ")");
  const sql = `SELECT LNAM FROM ${layer} WHERE ST_Intersects(geometry,
    GeomFromText('MULTILINESTRING(${parts.join(", ")})', 4326)) ORDER BY LNAM`;
  const result = execFileSync("ogr2ogr", [
    "-f", "GeoJSON", "/vsistdout/", file, "-dialect", "SQLite", "-sql", sql,
  ], { encoding: "utf8" });
  const features: { properties: { LNAM: string } }[] = JSON.parse(result).features;
  return features.map((feature) => feature.properties.LNAM);
}

it("detects the shortcut from open water to the old inner-harbour position", () => {
  expect(intersectedIds("land", [[-122.50107, 48.75088], [-122.49827, 48.75386]]))
    .toEqual(["022649F22C0EA1ED"]);
});

it("detects the breakwater and both submerged piers on the original Cap Sante segments", () => {
  const oldTurn: LonLat = [-122.60329, 48.51085];
  expect(intersectedIds("structures", [[-122.60556, 48.51229], oldTurn]))
    .toEqual(["02260969EBC5BCA6"]);
  expect(intersectedIds("structures", [oldTurn, [-122.59534, 48.50654]]))
    .toEqual(["02261883B686BCA6", "022679801260BCA6"]);
});

it("keeps every Anacortes spur and connecting edge clear of the three structures", () => {
  const lines = meshData.features.flatMap(({ properties, geometry }) => {
    const connects = [properties.slug, properties.from, properties.to].includes("anacortes");
    return connects && geometry.type === "LineString" ? [geometry.coordinates] : [];
  });
  expect(lines.length).toBeGreaterThan(1);
  expect(intersectedIds("structures", ...lines)).toEqual([]);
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
  expect(intersectedIds("land", points)).toEqual([]);
  expect(intersectedIds("structures", points)).toEqual([]);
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

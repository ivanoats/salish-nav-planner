// @vitest-environment node
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, assert, expect, it, vi } from "vitest";
import { loadDataset } from "@/adapters/inbound/next/load-dataset";
import { buildMeshGraph } from "@/domain/mesh-route";
import type { LonLat } from "@/domain/route-line";
import { buildGpxExport } from "../gpx-export";
import { resolveRouteTrack } from "../resolve-route-track";
import { buildRouteGraph, findRoute } from "../route-graph";

const land = join(import.meta.dirname, "fixtures/US5WA1KR-land.geojson");

// Intersect every segment, including segments whose two endpoints are in water.
function intersectedLandIds(points: readonly LonLat[]): string[] {
  const line = points.map(([lon, lat]) => `${lon} ${lat}`).join(", ");
  const sql = `SELECT LNAM FROM land WHERE ST_Intersects(geometry,
    GeomFromText('LINESTRING(${line})', 4326))`;
  const result = execFileSync("ogr2ogr", [
    "-f", "GeoJSON", "/vsistdout/", land, "-dialect", "SQLite", "-sql", sql,
  ], { encoding: "utf8" });
  const features: { properties: { LNAM: string } }[] = JSON.parse(result).features;
  return features.map((feature) => feature.properties.LNAM);
}

it("detects the shortcut from open water to the old inner-harbour position", () => {
  expect(intersectedLandIds([[-122.50107, 48.75088], [-122.49827, 48.75386]]))
    .toEqual(["022649F22C0EA1ED"]);
});

afterEach(() => vi.unstubAllEnvs());

it("exports the Anacortes approach clear of charted land in US5WA1KR", async () => {
  vi.stubEnv("SCRAPED_DATA_DIR", "e2e/fixtures/dataset");
  const data = await loadDataset();
  const graph = buildRouteGraph(data.edges, data);
  const mesh = buildMeshGraph(JSON.parse(readFileSync("public/data/salish-mesh.json", "utf8")));
  const places = new Map(data.locations.map((place) => [place.slug, place]));
  const route = findRoute(graph, "anacortes", "bellingham", 50);
  if (!route) throw new Error("Missing Anacortes to Bellingham route");
  const track = resolveRouteTrack(route, places, data.waypoints, data.passes, data.obstructions, mesh);
  const day = { dayNumber: 1, fromSlug: "anacortes", toSlug: "bellingham", source: "manual" as const, route: track };
  const gpx = buildGpxExport([day], places, "ready");
  if (gpx.status !== "ready") throw new Error(gpx.reason);
  const [exported] = gpx.routes;
  assert.isDefined(exported, "Expected an exported route for day one");
  const points = exported.points.map((point) => point.coordinates);
  expect(intersectedLandIds(points)).toEqual([]);
  const approach: LonLat = [-122.5085, 48.752];
  expect(points.at(-1)).toEqual(approach);
  for (const slug of ["bellingham", "squalicum"]) {
    expect(places.get(slug)).toMatchObject({ lon: approach[0], lat: approach[1] });
  }
});

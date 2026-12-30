// @vitest-environment node
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterEach, assert, expect, it, vi } from "vitest";
import { loadDataset } from "@/adapters/inbound/next/load-dataset";
import { buildMeshGraph, type MeshFeatureCollection } from "@ivanoats/water-routing";
import { passTransitsForDay } from "@/domain/pass-transit";
import { buildGpxExport } from "../gpx-export";
import { resolveRouteTrack } from "../resolve-route-track";
import { buildRouteGraph, findRoute } from "../route-graph";

const meshData: MeshFeatureCollection = JSON.parse(readFileSync("public/data/salish-mesh.json", "utf8"));
const mesh = buildMeshGraph(meshData);
const stale = buildMeshGraph({ features: meshData.features.filter((f) => !f.properties.reviewed) });
afterEach(() => vi.unstubAllEnvs());

it.each([["shilshole", "illahee"], ["illahee", "shilshole"]])(
  "uses the NOAA-screened Agate Passage track from %s to %s",
  async (fromSlug, toSlug) => {
    vi.stubEnv("SCRAPED_DATA_DIR", "e2e/fixtures/dataset");
    const data = await loadDataset();
    const places = new Map(data.locations.map((place) => [place.slug, place]));
    // Both rows link to the same route. The Seattle row omits the via name.
    const common = { nm: 14.3, hrMin: "2:03", routeUrl: "../routes2/route.0283.html" };
    const graph = buildRouteGraph([
      { ...common, from: "shilshole", to: "illahee", via: [] },
      { ...common, from: "illahee", to: "shilshole", via: ["Agate Passage"] },
    ], data);
    const route = findRoute(graph, fromSlug, toSlug, 50);
    assert.isNotNull(route);
    expect(route.totalNm).toBe(14.9);
    expect(route.legs[0]?.via).toEqual(["Agate Passage"]);
    expect(route.legs[0]?.obstructionIds).toEqual(["agate-pass-bridge"]);
    // 72 ft plus the 3 ft margin exceeds the 22.8 m ENC value.
    expect(findRoute(graph, fromSlug, toSlug, 71)).not.toBeNull();
    expect(findRoute(graph, fromSlug, toSlug, 72)).toBeNull();
    const resolve = (graph: typeof mesh | null) =>
      resolveRouteTrack(route, places, data.waypoints, data.passes, data.obstructions, graph);
    const resolved = resolve(mesh);
    const day = { dayNumber: 1, fromSlug, toSlug, source: "manual" as const, route: resolved };
    const result = buildGpxExport([day], places, "ready");
    if (result.status !== "ready") throw new Error(result.reason);
    const points = result.routes[0]?.points.map((point) => point.coordinates);
    assert.isDefined(points);
    expect(points).toEqual(resolved.legs[0]?.track?.coordinates);
    const ordered = fromSlug === "shilshole" ? points : points.toReversed();
    expect(ordered[0]).toEqual([-122.41116, 47.67754]);
    expect(ordered).toContainEqual([-122.56588, 47.71238]);
    expect(ordered.at(-1)).toEqual([-122.5918, 47.6006]);
    expect(result.routes[0]?.name).toContain("Illahee State Park (offshore approach)");
    // Pin every bend checked by scripts/mesh/agate-review.py, including the
    // Shilshole breakwater exit and the detour around Bainbridge Island.
    expect(createHash("sha256").update(JSON.stringify(ordered)).digest("hex")).toBe(
      "1028b5e77e896ad016a18abcdec13f2fc4bc6595e7d4d912a1306f1fd7b10b78"
    );
    const transits = passTransitsForDay({
      route: resolved, locationsBySlug: places, waypoints: data.waypoints,
      passes: data.passes, departureMinutes: 480, speedKnots: 6,
    });
    expect(transits.map(({ pass }) => pass.id)).toEqual(["agate-passage"]);
    expect(transits[0]?.offRouteNm).toBeLessThan(0.001);
    for (const unavailable of [null, stale]) {
      const fallback = resolve(unavailable);
      expect(fallback.legs[0]?.track?.coordinates).toEqual([]);
      expect(buildGpxExport([{ ...day, route: fallback }], places, "ready").status).toBe("unavailable");
    }
  }
);

it("preserves a separately named alternative instead of treating it as the blank table row", () => {
  const graph = buildRouteGraph([{
    from: "shilshole", to: "illahee", nm: 16, hrMin: "2:17", via: ["Rich Passage"], routeUrl: "",
  }]);
  expect(findRoute(graph, "shilshole", "illahee", 50)?.legs[0])
    .toMatchObject({ nm: 16, via: ["Rich Passage"] });
});

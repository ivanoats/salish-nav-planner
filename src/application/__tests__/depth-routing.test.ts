// @vitest-environment node
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, assert, beforeAll, expect, it, vi } from "vitest";
import { loadDataset, type Dataset } from "@/adapters/inbound/next/load-dataset";
import { buildMeshGraph, type MeshFeatureCollection } from "@ivanoats/water-routing";
import { buildGpxExport } from "../gpx-export";
import { resolveRouteTrack } from "../resolve-route-track";
import { buildRouteGraph, findRoute } from "../route-graph";

const collection: MeshFeatureCollection = JSON.parse(readFileSync("public/data/salish-mesh.json", "utf8"));
const mesh = buildMeshGraph(collection);
let data: Dataset;

beforeAll(async () => {
  vi.stubEnv("SCRAPED_DATA_DIR", "e2e/fixtures/dataset");
  data = await loadDataset();
  // The two unfixed endpoints aren't in the small browser fixture.
  data = { ...data, locations: [
    ...data.locations,
    { slug: "tsehum_hbr", name: "Tsehum Harbour", region: "CA", lon: -123.40437, lat: 48.67157 },
    { slug: "friday", name: "Friday Harbor", region: "US", lon: -123.01447, lat: 48.53963 },
  ] };
});
afterAll(() => vi.unstubAllEnvs());

// Pin the complete resolved lines checked in docs/canadian-route-review.md.
// The US digests must also match a separate MESH_WITHOUT_DEPTHS=1 build.
const cases = [
  { from: "french_creek", to: "malibu", via: ["Pender Harbour"], nm: 63.7,
    digest: "86b1facb0195f8b58501bbc8045801a5671e59716b7e434ae56e2cfef3863c6d" },
  { from: "tsehum_hbr", to: "victoria", via: [], nm: 25,
    digest: "c8115342a368aac1a0076274ec45096857e01e128d82febe067e7db5c68e2536" },
  { from: "friday", to: "port_angeles", via: ["San Juan Channel"], nm: 36.7,
    digest: "e5479fbb47c561fa76afc5bd816f370be0f90633f7e29b7a317da161fbe7dda2" },
  { from: "friday", to: "sekiu", via: [], nm: 64.2,
    digest: "9475fe74f3312f5624f14e2ebe475f48883cd53738c9e102af50818534a6f491" },
];

for (const edge of cases) {
  it.each([[edge.from, edge.to], [edge.to, edge.from]])("resolves and exports %s to %s", (from, to) => {
    const places = new Map(data.locations.map(p => [p.slug, p]));
    const graph = buildRouteGraph([{ ...edge, hrMin: "6:00", routeUrl: "" }], data);
    const route = findRoute(graph, from, to, 50);
    assert.isNotNull(route);
    const resolve = (network: typeof mesh | null) =>
      resolveRouteTrack(route, places, data.waypoints, data.passes, data.obstructions, network);
    const resolved = resolve(mesh);
    const track = resolved.legs[0]?.track;
    assert.isDefined(track);
    expect(track.source).toBe("mesh");
    const line = from === edge.from ? track.coordinates : track.coordinates.toReversed();
    expect(createHash("sha256").update(JSON.stringify(line)).digest("hex")).toBe(edge.digest);

    const day = { dayNumber: 1, fromSlug: from, toSlug: to, source: "manual" as const, route: resolved };
    const gpx = buildGpxExport([day], places, "ready");
    assert(gpx.status === "ready");
    expect(gpx.routes[0]?.points.map(p => p.coordinates)).toEqual(track.coordinates);
    if (edge.from === "french_creek") {
      expect(line).toContainEqual([-124.06852, 49.63051]);
      expect(gpx.routes[0]?.name).toContain("French Creek (offshore approach)");
      expect(gpx.routes[0]?.name).toContain("Malibu Rapids (southwest approach)");
      const stale = buildMeshGraph({ features: [{
        properties: {},
        geometry: { type: "LineString", coordinates: [line[0]!, line.at(-1)!] },
      }] });
      // The earlier mesh can still pass the via check but would snap the
      // French Creek endpoint to this nearby vertex.
      const shifted = buildMeshGraph({ features: [{
        properties: {},
        geometry: { type: "LineString", coordinates: [[-124.35475, 49.35455], ...line.slice(1)] },
      }] });
      for (const unavailable of [null, stale, shifted]) {
        const fallback = resolve(unavailable);
        expect(fallback.legs[0]?.track?.coordinates).toEqual([]);
        expect(buildGpxExport([{ ...day, route: fallback }], places, "ready").status).toBe("unavailable");
      }
    }
    if (edge.to === "victoria") expect(line).not.toContainEqual([-123.3927, 48.65243]);
    if (edge.to === "sekiu") expect(gpx.routes[0]?.name).toContain("Sekiu (offshore approach)");
  });
}

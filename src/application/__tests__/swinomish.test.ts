// @vitest-environment node
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterEach, assert, expect, it, vi } from "vitest";
import { loadDataset } from "@/adapters/inbound/next/load-dataset";
import { buildMeshGraph, type MeshFeatureCollection } from "@/domain/mesh-route";
import { passTransitsForDay } from "@/domain/pass-transit";
import { buildGpxExport } from "../gpx-export";
import { resolveRouteTrack } from "../resolve-route-track";
import { buildRouteGraph, findRoute } from "../route-graph";

const meshData: MeshFeatureCollection = JSON.parse(readFileSync("public/data/salish-mesh.json", "utf8"));
const mesh = buildMeshGraph(meshData);
const laConner = "la_conner";
const oakHarbor = "oak_harbor";

afterEach(() => vi.unstubAllEnvs());

async function benchmark() {
  vi.stubEnv("SCRAPED_DATA_DIR", "e2e/fixtures/dataset");
  const data = await loadDataset();
  // Use the published mileage. The synthetic fixture's shorter distance
  // can mask a missed bridge in the proximity/through-distance heuristic.
  const edges = [{ from: laConner, to: oakHarbor, nm: 16.3, hrMin: "2:20", via: [], routeUrl: "" }];
  const graph = buildRouteGraph(edges, data);
  const places = new Map(data.locations.map((place) => [place.slug, place]));
  return { data, graph, places };
}

it.each([[laConner, oakHarbor], [oakHarbor, laConner]])(
  "preserves the reviewed bends and checks Rainbow Bridge from %s to %s",
  async (fromSlug, toSlug) => {
    const { graph, data, places } = await benchmark();
    const route = findRoute(graph, fromSlug, toSlug, 50);
    assert.isNotNull(route);
    expect(route.legs[0]?.obstructionIds).toEqual(["rainbow-bridge"]);
    expect(findRoute(graph, fromSlug, toSlug, 73)).toBeNull(); // 76 ft with masthead margin

    const track = resolveRouteTrack(route, places, data.waypoints, data.passes, data.obstructions, mesh);
    const transit = passTransitsForDay({
      route: track, locationsBySlug: places, waypoints: data.waypoints,
      passes: data.passes, departureMinutes: 480, speedKnots: 6,
    }).find((item) => item.pass.id === "swinomish-channel");
    assert.isDefined(transit);
    expect(transit.timingPoint).toBe("south entrance");
    expect(transit.offRouteNm).toBeCloseTo(0);
    expect(Math.round(transit.etaMinutes)).toBe(fromSlug === laConner ? 518 : 605);
    const day = { dayNumber: 1, fromSlug, toSlug, source: "manual" as const, route: track };
    const gpx = buildGpxExport([day], places, "ready");
    if (gpx.status !== "ready") throw new Error(gpx.reason);
    const points = gpx.routes[0]?.points;
    assert.isDefined(points);
    const ordered = fromSlug === laConner ? points : points.toReversed();
    expect(ordered[0]?.name).toBe("La Conner (channel)");
    expect(ordered.at(-1)?.name).toBe("Oak Harbor (offshore approach)");
    // Pin the exact geometry checked by scripts/mesh/swinomish-review.py.
    // Recheck the serialized files against the ENC cells before updating.
    const coordinates = ordered.map((p) => p.coordinates);
    expect(coordinates).toHaveLength(34);
    expect(createHash("sha256").update(JSON.stringify(coordinates)).digest("hex"))
      .toBe("e5c68e5a4bc96e9164d3b296cd907dc9d5856e07a779b2728d8a06eafd980c45");
  }
);

it("blocks export when only unreviewed tracks pass near the bridge", async () => {
  const { graph, data, places } = await benchmark();
  const route = findRoute(graph, laConner, oakHarbor, 50);
  assert.isNotNull(route);
  const stale = buildMeshGraph({
    features: meshData.features.map((feature) => ({ ...feature, properties: {} })),
  });
  const resolved = resolveRouteTrack(route, places, data.waypoints, data.passes, data.obstructions, stale);
  const day = { dayNumber: 1, fromSlug: laConner, toSlug: oakHarbor, source: "manual" as const, route: resolved };
  expect(buildGpxExport([day], places, "ready")).toEqual({
    status: "unavailable", reason: "Day 1: Route geometry is approximate.",
  });
});

it.each(["cornet_bay", "deception_pass", "port_ludlow", "port_townsend", "poulsbo", "skyline"])(
  "keeps a tall rig from detouring under Rainbow Bridge by way of %s",
  async (stop) => {
    const { data } = await benchmark();
    const edge = (from: string, to: string, nm: number) => ({ from, to, nm, hrMin: "2:00", via: [], routeUrl: "" });
    const graph = buildRouteGraph([
      edge(laConner, oakHarbor, 16.3),
      edge(laConner, stop, 8.6),
      edge(stop, oakHarbor, 18.1),
      // Leaves by the north end of the channel, so the bridge never applies.
      edge(laConner, "lopez_island", 26.6),
      edge("lopez_island", oakHarbor, 37.3),
    ], data);
    const stops = (mast: number) => findRoute(graph, laConner, oakHarbor, mast)?.legs.map((leg) => leg.to);
    expect(stops(72)).toEqual([oakHarbor]);
    expect(stops(73)).toEqual(["lopez_island", oakHarbor]);
  }
);

it.each([[laConner, "lopez_island"], ["lopez_island", laConner]])(
  "distinguishes the southern and northern passages from %s to %s",
  async (from, to) => {
    const { data } = await benchmark();
    const south = { from, to, via: ["Middle Channel", "Deception Pass"], nm: 28.3, hrMin: "4:03", routeUrl: "" };
    const north = { ...south, via: ["Thatcher Pass", "Guemes Channel"], nm: 26.6 };
    const southOnly = buildRouteGraph([south], data);
    expect(findRoute(southOnly, from, to, 72)?.legs[0]?.obstructionIds).toContain("rainbow-bridge");
    expect(findRoute(southOnly, from, to, 73)).toBeNull();
    const both = buildRouteGraph([south, north], data);
    expect(findRoute(both, from, to, 73)?.legs[0]?.via).toEqual(north.via);
  }
);

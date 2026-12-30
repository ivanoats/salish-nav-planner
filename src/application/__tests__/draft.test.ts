// @vitest-environment node
import { readFileSync } from "node:fs";
import { assert, describe, expect, it } from "vitest";
import { createComposition } from "@/composition-root";
import type { Location } from "@/domain/location";
import { buildLaneNetwork, buildMeshGraph, findTrack, type LonLat, type MeshFeatureCollection } from "@ivanoats/water-routing";

const read = (name: string) => JSON.parse(readFileSync(`public/data/${name}.json`, "utf8"));
const collection: MeshFeatureCollection = read("salish-mesh");
const mesh = buildMeshGraph(collection);

describe("a planned trip with a draft", () => {
  const places: Location[] = [
    { slug: "a", name: "A", region: "US", lat: 0, lon: 0 },
    { slug: "b", name: "B", region: "US", lat: 0, lon: 0.05 },
  ];
  const water = buildMeshGraph({ features: [{
    properties: { segmentDepths: { 1: [[3, 6, 1]] } },
    geometry: { type: "LineString", coordinates: [[0, 0], [0.02, 0], [0.03, 0], [0.05, 0]] },
  }] });
  const plan = (draftFeet?: number) => {
    const planner = createComposition({
      locations: places, edges: [{ from: "a", to: "b", nm: 3, via: [], hrMin: "0:30", routeUrl: "" }],
      obstructions: [], passes: [], waypoints: [], windZones: [],
    });
    const [day] = planner.planTrip({
      startSlug: "a", firstDestinationSlug: "b", endSlug: null, days: 1, mastHeightFeet: 50, draftFeet,
      range: { minNm: 0, maxNm: 100 }, overrides: new Map(),
    }, water);
    return day?.route?.legs[0];
  };

  it("lists the shallows on a leg", () => {
    expect(plan(2)?.shallows).toMatchObject([{ leastFeet: 3, mostFeet: 6 }]);
    expect(plan(1)?.shallows).toEqual([]);
    expect(plan()?.shallows).toEqual([]);
  });

  it("drops a leg whose only water is too shallow", () => {
    expect(plan(5)).toBeUndefined();
  });
});

describe("the published network", () => {
  it("holds each deeper way once, whichever way it runs", () => {
    const ways = collection.features.flatMap(({ geometry, properties }) =>
      properties.kind === "deeper" && geometry.type === "LineString" ? [geometry.coordinates] : []);
    const keys = ways.map((way) => [way, way.toReversed()].map((line) => JSON.stringify(line)).sort((a, b) => a.localeCompare(b))[0]);
    expect(new Set(keys).size).toBe(ways.length);
  });

  // NOAA US5SEAFL charts three fixed bridges here with no clearance.
  it("keeps deeper ways out of the East Waterway in Seattle", () => {
    const under = collection.features.filter(({ geometry, properties }) =>
      properties.kind === "deeper" && geometry.type === "LineString" && geometry.coordinates.some(([lon, lat]) =>
        lon > -122.3475 && lon < -122.3435 && lat > 47.569 && lat < 47.575));
    expect(under.map(({ properties }) => properties.id)).toEqual([]);
  });

  it("carries charted depths and deeper ways beside its lines", () => {
    const lines = collection.features.filter(({ geometry }) => geometry.type === "LineString");
    expect(lines.filter(({ properties }) => properties.segmentDepths).length).toBeGreaterThan(500);
    const deeper = lines.filter(({ properties }) => properties.kind === "deeper");
    expect(deeper.length).toBeGreaterThan(100);
    const ids = new Set(lines.map(({ properties }) => properties.id));
    expect(deeper.every(({ properties }) => ids.has(properties.beside))).toBe(true);
  });

  it("joins every deeper way to the network at both ends", () => {
    for (const { properties, geometry } of collection.features) {
      if (properties.kind !== "deeper") continue;
      assert(geometry.type === "LineString");
      for (const [lon, lat] of [geometry.coordinates[0], geometry.coordinates.at(-1)] as [number, number][]) {
        const node = mesh.nodes[mesh.byKey.get(`${lon},${lat}`) ?? -1];
        expect(node?.edges.length, String(properties.id)).toBeGreaterThan(1);
      }
    }
  });
});

const laneMesh = buildLaneNetwork(mesh, read("traffic-lanes")).mesh;
describe.each([false, true])("charted draft regressions (reverse=%s)", (reverse) => {
  const trip = (a: LonLat, b: LonLat) => {
    const at = ([lon, lat]: LonLat) => ({ lon, lat, exact: true });
    return { from: at(reverse ? b : a), to: at(reverse ? a : b), depthFeet: 8 };
  };

  it("keeps all six short Sandy Point steps in the US5WA1KO warning", () => {
    const result = findTrack(mesh, trip([-122.7106, 48.7876], [-122.7118, 48.7876]));
    assert(result.status === "found");
    expect(result.shallows).toMatchObject([{ leastFeet: 0, mostFeet: 6 }]);
    expect(result.shallows[0]!.nm * 1852).toBeCloseTo(88, 0);
  });

  it("locates the Blaine to Active Pass shoal near its eastern end", () => {
    const result = findTrack(mesh, trip([-123.01901, 48.96576], [-123.14849, 48.96073]));
    assert(result.status === "found");
    expect(result.shallows).toHaveLength(1);
    expect(result.shallows[0]!.lon).toBeCloseTo(-123.01955, 4);
    expect(result.shallows[0]!.lat).toBeCloseTo(48.96574, 4);
  });

  it("retains the charted band on the lane rail", () => {
    const result = findTrack(laneMesh, trip([-123.11352, 48.17993], [-123.11592, 48.17992]));
    assert(result.status === "found");
    expect(result.shallows).toMatchObject([{ leastFeet: 6, mostFeet: 18 }]);
    expect(result.shallows[0]!.nm).toBeCloseTo(0.024, 3);
  });

  it("closes the reviewed La Conner to Oak Harbor route for an 11 ft draft", () => {
    const request = {
      ...trip([-122.4969, 48.40072], [-122.6495, 48.277]),
      spans: read("obstructions"), airDraftFeet: 53, expectedNm: 16.3,
      reviewedSpanIds: ["rainbow-bridge"], requiredSpanIds: ["rainbow-bridge"],
    };
    expect(findTrack(mesh, request).status).toBe("found");
    expect(findTrack(mesh, { ...request, depthFeet: 13 })).toMatchObject({ status: "blocked", spans: [] });
  });
});

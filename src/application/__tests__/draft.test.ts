// @vitest-environment node
import { readFileSync } from "node:fs";
import { assert, describe, expect, it } from "vitest";
import { createComposition } from "@/composition-root";
import type { Location } from "@/domain/location";
import { buildMeshGraph, type MeshFeatureCollection } from "@ivanoats/water-routing";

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

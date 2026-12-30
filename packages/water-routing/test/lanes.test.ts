// @vitest-environment node
import { readFileSync } from "node:fs";
import { assert, describe, expect, it } from "vitest";
import { buildMeshGraph, meshPathCoordinates } from "../src/mesh.ts";
import type { LonLat } from "../src/types.ts";
import { laneMiles, withLaneCrossings, type TrafficLanes } from "../src/lanes.ts";

const charted: TrafficLanes = JSON.parse(readFileSync("public/data/traffic-lanes.json", "utf8"));

/** One north-south lane, 1.2 NM wide and 12 NM long, with a crossing each mile. */
const lane: TrafficLanes = {
  areas: [{ flow: 0, ring: [[-122.515, 47.9], [-122.485, 47.9], [-122.485, 48.1], [-122.515, 48.1], [-122.515, 47.9]] }],
  rails: [[[-122.518, 47.9], [-122.518, 48.1]], [[-122.482, 47.9], [-122.482, 48.1]]],
  crossings: Array.from({ length: 11 }, (_, mile) => {
    const lat = Math.round((47.9167 + mile / 60) * 1e5) / 1e5;
    return [[-122.518, lat], [-122.482, lat]] as const;
  }),
};
const line = (...coordinates: LonLat[]) =>
  ({ properties: {}, geometry: { type: "LineString" as const, coordinates } });
const at = ([lon, lat]: LonLat) => ({ lon, lat });
const west: LonLat = [-122.55, 47.95];
const east: LonLat = [-122.45, 48.05];

describe("laneMiles", () => {
  it("counts only miles in the lane, and tells square headings from others", () => {
    const square = laneMiles([[-122.55, 48], [-122.45, 48]], lane);
    expect(square.nm).toBeCloseTo(1.2, 1);
    expect(square.obliqueNm).toBe(0);

    const slanting = laneMiles([west, east], lane);
    expect(slanting.obliqueNm).toBeCloseTo(slanting.nm);
    expect(slanting.nm).toBeGreaterThan(1.8);

    expect(laneMiles([[-122.55, 47.9], [-122.55, 48.1]], lane)).toEqual({ nm: 0, obliqueNm: 0 });
  });

  it("treats either way across as square and either way along as not", () => {
    for (const points of [[[-122.55, 48], [-122.45, 48]], [[-122.45, 48], [-122.55, 48]]] as LonLat[][]) {
      expect(laneMiles(points, lane).obliqueNm).toBe(0);
    }
    for (const points of [[[-122.5, 47.95], [-122.5, 48]], [[-122.5, 48], [-122.5, 47.95]]] as LonLat[][]) {
      expect(laneMiles(points, lane).obliqueNm).toBeCloseTo(3, 1);
    }
  });
});

describe("withLaneCrossings", () => {
  const mesh = buildMeshGraph({ features: [line(west, east)] });

  it("turns a slanting crossing into a square one between the same ends", () => {
    const path = meshPathCoordinates(withLaneCrossings(mesh, lane), at(west), at(east));
    assert.isNotNull(path);
    expect([path[0], path.at(-1)]).toEqual([west, east]);
    const { nm, obliqueNm } = laneMiles(path, lane);
    expect(nm).toBeGreaterThan(1);
    expect(obliqueNm).toBe(0);
  });

  it("leaves the network it was given alone", () => {
    withLaneCrossings(mesh, lane);
    expect(meshPathCoordinates(mesh, at(west), at(east))).toEqual([west, east]);
  });

  it("still gets across at an angle where there is no square crossing", () => {
    const network = withLaneCrossings(mesh, { ...lane, crossings: [] });
    const path = meshPathCoordinates(network, at(west), at(east));
    assert.isNotNull(path);
    expect(laneMiles(path, lane).obliqueNm).toBeGreaterThan(1);
  });

  it("keeps depth penalties on traced lines", () => {
    // The short way is shallow, so the search prefers the longer line.
    const shallow = { ...line([-122.55, 47.95], [-122.55, 48]), properties: { segmentPenalties: { 0: 5 } } };
    const detour = line([-122.55, 47.95], [-122.58, 47.975], [-122.55, 48]);
    const network = withLaneCrossings(buildMeshGraph({ features: [shallow, detour] }), lane);
    expect(meshPathCoordinates(network, at(west), at([-122.55, 48]))).toHaveLength(3);
  });
});

describe("the charted lanes", () => {
  it("has crossings that are square to every lane they meet", () => {
    expect(charted.crossings.length).toBeGreaterThan(500);
    for (const crossing of charted.crossings) {
      const { nm, obliqueNm } = laneMiles(crossing, charted);
      expect(nm, JSON.stringify(crossing)).toBeGreaterThan(0);
      expect(obliqueNm, JSON.stringify(crossing)).toBe(0);
    }
  });

  it("has rails that stay out of the lanes", () => {
    for (const rail of charted.rails) expect(laneMiles(rail, charted).nm).toBe(0);
  });
});

it("measures the same oblique clip near Blaine after a rail splits the segment", () => {
  const a: LonLat = [-123.01901, 48.96576];
  const b: LonLat = [-123.14849, 48.96073];
  const split: LonLat = [a[0] + (b[0] - a[0]) * 0.947, a[1] + (b[1] - a[1]) * 0.947];
  for (const points of [[a, b], [a, split, b], [b, split, a], [b, a]]) {
    expect(laneMiles(points, charted).obliqueNm).toBeCloseTo(0.0573, 4);
  }
});

it("counts overlapping areas once and checks every flow, including on a short clip", () => {
  const ring = lane.areas[0]?.ring;
  assert.isDefined(ring);
  const overlap = { ...lane, areas: [{ flow: 0, ring }, { flow: 90, ring }] };
  const line: LonLat[] = [[-122.53, 48], [-122.5145, 48]];
  const { nm, obliqueNm } = laneMiles(line, overlap);
  expect(nm).toBeCloseTo(0.0201, 4);
  expect(obliqueNm).toBe(nm);
});

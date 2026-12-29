// @vitest-environment node
import { readFileSync } from "node:fs";
import { assert, describe, expect, it } from "vitest";
import { buildMeshGraph, meshPathCoordinates } from "../mesh-route";
import type { LonLat } from "../route-line";
import { laneMiles, withLaneCrossings, type TrafficLanes } from "../traffic-lanes";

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

describe("laneMiles on a split segment", () => {
  it("measures the same however the segment is split", () => {
    // Clips a corner of the lane, for less than the length of either piece.
    const [from, to]: LonLat[] = [[-122.53, 48.09], [-122.49, 48.11]] as LonLat[];
    assert(from !== undefined && to !== undefined);
    const whole = laneMiles([from, to], lane);
    expect(whole.obliqueNm).toBeGreaterThan(0);
    for (const t of [0.1, 0.37, 0.5, 0.52, 0.9]) {
      const split: LonLat = [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
      expect(laneMiles([from, split, to], lane).obliqueNm).toBeCloseTo(whole.obliqueNm, 4);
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
    // Stored positions are rounded to about a metre, so a rail end can touch an edge.
    for (const rail of charted.rails) expect(laneMiles(rail, charted).nm).toBeLessThan(0.001);
  });
});

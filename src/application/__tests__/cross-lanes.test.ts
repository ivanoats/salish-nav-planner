// @vitest-environment node
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, assert, beforeAll, expect, it, vi } from "vitest";
import { loadDataset, type Dataset } from "@/adapters/inbound/next/load-dataset";
import { createComposition, type TripRequest } from "@/composition-root";
import { polylineLengthNm, reversedOverlapNm } from "@/domain/geo";
import type { Location } from "@/domain/location";
import { buildMeshGraph, type MeshFeatureCollection } from "@/domain/mesh-route";
import { buildLaneNetwork, laneMiles, type TrafficLanes } from "@/domain/traffic-lanes";
import { crossLanesSquarely } from "../cross-lanes";
import { buildGpxExport } from "../gpx-export";

const read = (name: string) => JSON.parse(readFileSync(`public/data/${name}`, "utf8"));
const lanes: TrafficLanes = read("traffic-lanes.json");
const collection: MeshFeatureCollection = read("salish-mesh.json");
const mesh = buildMeshGraph(collection);
const network = buildLaneNetwork(mesh, lanes);
let data: Dataset;

beforeAll(async () => {
  vi.stubEnv("SCRAPED_DATA_DIR", "e2e/fixtures/dataset");
  data = await loadDataset();
});
afterAll(() => vi.unstubAllEnvs());

const request = (startSlug: string, firstDestinationSlug: string): TripRequest => ({
  startSlug, firstDestinationSlug, endSlug: null, days: 1,
  range: { minNm: 0, maxNm: 100 }, overrides: new Map(), mastHeightFeet: 50,
});
const legOf = (days: ReturnType<ReturnType<typeof createComposition>["planTrip"]>) => {
  const leg = days[0]?.route?.legs[0];
  assert.isDefined(leg);
  return leg;
};

it.each([["kingston", "edmonds"], ["edmonds", "kingston"]])(
  "redraws %s to %s to cross squarely, with the same plan", (from, to) => {
    const planner = createComposition(data);
    const usual = legOf(planner.planTrip(request(from, to), mesh));
    const days = planner.planTrip(request(from, to), mesh, network);
    const square = legOf(days);
    assert(usual.track !== undefined && square.track !== undefined && square.laneCrossing !== undefined);

    expect(laneMiles(usual.track.coordinates, lanes).obliqueNm).toBeGreaterThan(1);
    expect(laneMiles(square.track.coordinates, lanes).obliqueNm).toBeLessThan(0.05);
    expect(laneMiles(square.track.coordinates, lanes).nm).toBeGreaterThan(0.5);
    expect(square.laneCrossing.square).toBe(true);
    expect(Math.abs(square.laneCrossing.extraNm)).toBeLessThan(2);

    expect(square.track.source).toBe("mesh");
    expect(square.track.coordinates[0]).toEqual(usual.track.coordinates[0]);
    expect(square.track.coordinates.at(-1)).toEqual(usual.track.coordinates.at(-1));
    expect(square.nm).toBe(usual.nm);
    expect(square.obstructionIds).toEqual(usual.obstructionIds);
    const result = buildGpxExport(days, new Map(data.locations.map((l) => [l.slug, l])), "ready");
    if (result.status !== "ready") throw new Error(result.reason);
    const points = result.routes[0]?.points;
    expect(points?.at(from === "kingston" ? 0 : -1)).toEqual({
      name: "Kingston (offshore approach)", coordinates: [-122.498, 47.7916],
    });
  });

it("leaves a leg that never enters the lanes alone", () => {
  const planner = createComposition(data);
  const usual = legOf(planner.planTrip(request("la_conner", "oak_harbor"), mesh));
  expect(legOf(planner.planTrip(request("la_conner", "oak_harbor"), mesh, network))).toBe(usual);
});

it("says so when no square track fits, and keeps the usual one", () => {
  const planner = createComposition(data);
  const usual = legOf(planner.planTrip(request("kingston", "edmonds"), mesh));
  const stuck = buildLaneNetwork(mesh, { ...lanes, rails: [], crossings: [] });
  const leg = legOf(planner.planTrip(request("kingston", "edmonds"), mesh, stuck));
  expect(leg.track).toEqual(usual.track);
  expect(leg.laneCrossing).toEqual({ square: false, extraNm: 0 });
});

// Use the exact mesh endpoints. The browser fixture has only some of
// these harbours, and the full scraped tables are private.
const locations: Location[] = collection.features.flatMap(({ properties, geometry }) => {
  const { slug, region } = properties;
  if (geometry.type !== "Point" || typeof slug !== "string" ||
      (region !== "US" && region !== "CA")) return [];
  const [lon, lat] = geometry.coordinates;
  return [{ slug, name: slug, region, lon, lat }];
});
const places = new Map(locations.map((location) => [location.slug, location]));

// Pin the full GPX lines checked against the ENCs in ADR 0013.
const trips = [
  { from: "kingston", to: "blake_island", nm: 15.6, via: [],
    digest: "c622b5d389dc65c4db12060c17dc214fd785e6a8547974e1492ddcef29276348" },
  { from: "kingston", to: "edmonds", nm: 4.6, via: [],
    digest: "bc68847cf883dabaee061bb34c46e585a6df785602611094392a222d118e4d42" },
  { from: "anacortes", to: "false_creek", nm: 66.7, via: [],
    digest: "ac79d1caf4e476ff2c292b6d57052944da8a6b5593e9b1e69f1b6eeccbe34ed5" },
  { from: "blaine", to: "active_pass", nm: 23.4, via: ["Crossing Strait of Georgia"],
    digest: "28ea68ae62ea1e43f43709843086f621c9c8d6b4db72d58cb0f2ca4aa7bb246e" },
];
for (const { digest, ...trip } of trips) {
  it.each([[trip.from, trip.to], [trip.to, trip.from]])(
    "exports %s to %s without reversing or crossing obliquely", (from, to) => {
      const planner = createComposition({
        ...data, locations, edges: [{ ...trip, hrMin: "1:00", routeUrl: "" }],
      });
      const days = planner.planTrip(request(from, to), mesh, network);
      const leg = legOf(days);
      const result = buildGpxExport(days, places, "ready");
      if (result.status !== "ready") throw new Error(result.reason);
      const points = result.routes[0]?.points.map((p) => p.coordinates);
      assert.isDefined(points);
      expect(leg.laneCrossing?.square).toBe(true);
      expect(reversedOverlapNm(points.map(([lon, lat]) => ({ lon, lat })))).toBeLessThanOrEqual(0.1);
      expect(laneMiles(points, lanes).obliqueNm).toBe(0);
      const ordered = from === trip.from ? points : points.toReversed();
      expect(createHash("sha256").update(JSON.stringify(ordered)).digest("hex")).toBe(digest);
    }
  );
}

it("rejects a partial reversal returned by a whole-leg search", () => {
  const planner = createComposition(data);
  const usual = legOf(planner.planTrip(request("kingston", "edmonds"), mesh));
  const stuck = buildLaneNetwork(mesh, { ...lanes, rails: [], crossings: [] });
  // A straight return over just part of the preceding segment outside
  // the lanes. No pair of steps has identical endpoints.
  const candidate = crossLanesSquarely(usual, stuck, {
    locationsBySlug: places,
    obstructions: data.obstructions,
    passagesOf: () => [],
    resolve: (leg) => ({
      ...leg,
      track: { source: "mesh", coordinates: [[-122.5, 47.79], [-122.5, 47.8], [-122.5, 47.795]] },
    }),
  });
  expect(candidate.laneCrossing?.square).toBe(false);
  expect(candidate.track).toBe(usual.track);
});

it.each([["sekiu", "everett"], ["everett", "sekiu"]])(
  "does not loop back to reach a crossing from %s to %s", (from, to) => {
    // The mileage is about the length of the usual track, not the published one.
    const planner = createComposition({
      ...data, locations, edges: [{ from, to, nm: 100, via: [], hrMin: "1:00", routeUrl: "" }],
    });
    const trip = { ...request(from, to), range: { minNm: 0, maxNm: 200 } };
    const milesOf = (days: Parameters<typeof legOf>[0]) =>
      polylineLengthNm((legOf(days).track?.coordinates ?? []).map(([lon, lat]) => ({ lon, lat })));
    const days = planner.planTrip(trip, mesh, network);
    expect(legOf(days).laneCrossing?.square).toBe(true);
    // Pinned to where the usual track enters each lane, this grew by 5.5 NM.
    expect(milesOf(days) - milesOf(planner.planTrip(trip, mesh))).toBeLessThan(4.5);
  });

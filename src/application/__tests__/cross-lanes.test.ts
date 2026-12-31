// @vitest-environment node
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, assert, beforeAll, expect, it, vi } from "vitest";
import { loadDataset, type Dataset } from "@/adapters/inbound/next/load-dataset";
import { createComposition, type TripRequest } from "@/composition-root";
import {
  buildLaneNetwork,
  buildMeshGraph,
  laneMiles,
  type MeshFeatureCollection,
  polylineLengthNm,
  reversedOverlapNm,
  type TrafficLanes,
} from "@ivanoats/water-routing";
import type { Location } from "@/domain/location";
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
  // The open water shortcuts would give it a square way across.
  assert.isDefined(mesh.withoutShortcuts);
  const stuck = buildLaneNetwork(mesh.withoutShortcuts(), { ...lanes, rails: [], crossings: [] });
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
    digest: "ffbd4ba251f6ab36f84f466ca4a9dd18e13d483aa26888ee9dd2d6bb066d1e1c" },
  { from: "kingston", to: "edmonds", nm: 4.6, via: [],
    digest: "bc68847cf883dabaee061bb34c46e585a6df785602611094392a222d118e4d42" },
  // Its usual track passes outside the lanes, so nothing has to be redrawn.
  { from: "anacortes", to: "false_creek", nm: 66.7, via: [], unchanged: true,
    digest: "ce9d70decc0f491b27df69c799dc5ddee064b7d92e98b887f17a8cf6257bc3c9" },
  { from: "blaine", to: "active_pass", nm: 23.4, via: ["Crossing Strait of Georgia"],
    digest: "594f0b62f07d1cbaf208920369e71b48a8e4d458212556fe2ed58e8377f94379" },
];
for (const { digest, unchanged, ...trip } of trips) {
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
      expect(leg.laneCrossing?.square).toBe(unchanged ? undefined : true);
      expect(reversedOverlapNm(points.map(([lon, lat]) => ({ lon, lat })))).toBeLessThanOrEqual(0.1);
      expect(laneMiles(points, lanes).obliqueNm).toBe(0);
      const ordered = from === trip.from ? points : points.toReversed();
      expect(createHash("sha256").update(JSON.stringify(ordered)).digest("hex")).toBe(digest);
    }
  );
}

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

// @vitest-environment node
import { readFileSync } from "node:fs";
import { afterAll, assert, beforeAll, expect, it, vi } from "vitest";
import { loadDataset, type Dataset } from "@/adapters/inbound/next/load-dataset";
import { createComposition, type TripRequest } from "@/composition-root";
import { buildMeshGraph } from "@/domain/mesh-route";
import { buildLaneNetwork, laneMiles, type TrafficLanes } from "@/domain/traffic-lanes";
import { polylineLengthNm, runsBackNm } from "@/domain/geo";
import type { Location } from "@/domain/location";
import type { LonLat } from "@/domain/route-line";
import { buildGpxExport } from "../gpx-export";

const read = (name: string) => JSON.parse(readFileSync(`public/data/${name}`, "utf8"));
const lanes: TrafficLanes = read("traffic-lanes.json");
const mesh = buildMeshGraph(read("salish-mesh.json"));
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
    expect(buildGpxExport(days, new Map(data.locations.map((l) => [l.slug, l])), "ready").status).toBe("ready");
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

const port = (slug: string, region: "US" | "CA", lat: number, lon: number): Location =>
  ({ slug, name: slug, region, lat, lon });
const ports = [
  port("kingston", "US", 47.79326, -122.49887),
  port("blake_island", "US", 47.53633, -122.48348),
  port("anacortes", "US", 48.512, -122.593),
  port("false_creek", "CA", 49.27216, -123.13251),
  port("blaine", "US", 48.99203, -122.76516),
  port("active_pass", "CA", 48.86038, -123.31128),
  port("sekiu", "US", 48.26436, -124.28887),
  port("everett", "US", 47.99762, -122.22352),
];

/** Miles here are about the length of the usual track, not published ones. */
const pairs: [string, string, number][] = [
  ["kingston", "blake_island", 17],
  ["anacortes", "false_creek", 75],
  ["blaine", "active_pass", 25],
  ["sekiu", "everett", 100],
];

it.each(pairs.flatMap(([from, to, nm]) => [[from, to, nm], [to, from, nm]] as const))(
  "crosses squarely from %s to %s without turning back", (from, to, nm) => {
    const planner = createComposition({
      ...data, locations: ports, edges: [{ from, to, nm, via: [], hrMin: "1:00", routeUrl: "" }],
    });
    const trip = { ...request(from, to), range: { minNm: 0, maxNm: 200 } };
    const usual = legOf(planner.planTrip(trip, mesh));
    const square = legOf(planner.planTrip(trip, mesh, network));
    assert(usual.track !== undefined && square.track !== undefined);
    const points = (line: readonly LonLat[]) => line.map(([lon, lat]) => ({ lon, lat }));
    const [before, after] = [points(usual.track.coordinates), points(square.track.coordinates)];

    expect(square.laneCrossing?.square).toBe(true);
    expect(laneMiles(square.track.coordinates, lanes).obliqueNm).toBeLessThan(0.05);
    expect(runsBackNm(after)).toBeLessThanOrEqual(runsBackNm(before) + 0.05);
    // A repair pinned to where the usual track enters a lane loops back for miles.
    expect(polylineLengthNm(after)).toBeLessThan(polylineLengthNm(before) * 1.05);
  });

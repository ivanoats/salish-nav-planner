// @vitest-environment node
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterEach, assert, expect, it, vi } from "vitest";
import { loadDataset } from "@/adapters/inbound/next/load-dataset";
import { buildMeshGraph, type MeshFeatureCollection } from "@ivanoats/water-routing";
import { buildGpxExport } from "../gpx-export";
import { resolveRouteTrack } from "../resolve-route-track";
import { buildRouteGraph, findRoute, rankNextDestinations } from "../route-graph";
import { NoaaCurrentPredictions } from "@/adapters/outbound/noaa-current-predictions";
import { currentAtMs, nextSlackAfter, transitAdviceAt } from "@/domain/tidal";
import { createWindField } from "@/domain/wind-field";
import { buildDayConditions } from "../day-conditions";

const meshData: MeshFeatureCollection = JSON.parse(readFileSync("public/data/salish-mesh.json", "utf8"));
const mesh = buildMeshGraph(meshData);
const origin = "cornet_bay";
const destination = "port_townsend";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function benchmark() {
  vi.stubEnv("SCRAPED_DATA_DIR", "e2e/fixtures/dataset");
  const data = await loadDataset();
  const places = new Map(data.locations.map((p) => [p.slug, p]));
  const edge = (from: string, to: string, nm: number, via: string[] = []) =>
    ({ from, to, nm, hrMin: "3:06", via, routeUrl: "" });
  const graph = buildRouteGraph([
    edge(origin, destination, 21.7, ["Deception Pass"]),
    edge(destination, origin, 21.7),
    edge(origin, "deception_pass", 1.1),
    edge("deception_pass", destination, 20.7),
    edge(origin, "anacortes", 13.5, ["Deception Pass"]),
    edge("anacortes", destination, 35),
  ], data);
  return { places, graph, data };
}

it.each([[origin, destination], [destination, origin]])(
  "keeps the charted line and only the main span from %s to %s",
  async (fromSlug, toSlug) => {
    const { places, graph, data } = await benchmark();
    const route = findRoute(graph, fromSlug, toSlug, 50);
    assert.isNotNull(route);
    expect(route.totalNm).toBe(24.5);
    expect(route.legs).toHaveLength(1);
    expect(route.legs[0]?.obstructionIds).toEqual(["deception-pass-bridge"]);
    expect(findRoute(graph, fromSlug, toSlug, 101)).toBeNull();
    const resolve = (geometry: typeof mesh) =>
      resolveRouteTrack(route, places, data.waypoints, data.passes, data.obstructions, geometry);
    const day = { dayNumber: 1, fromSlug, toSlug, source: "manual" as const, route: resolve(mesh) };
    const gpx = buildGpxExport([day], places, "ready");
    if (gpx.status !== "ready") throw new Error(gpx.reason);
    const points = gpx.routes[0]?.points;
    assert.isDefined(points);
    const ordered = fromSlug === origin ? points : points.toReversed();
    expect(ordered[0]?.name).toBe("Cornet Bay (approach)");
    expect(ordered).toHaveLength(23);
    // Repeat scripts/mesh/deception-review.py before changing this digest.
    expect(createHash("sha256").update(JSON.stringify(ordered.map((p) => p.coordinates))).digest("hex"))
      .toBe("228538b0e38456e396c52fd3b176fe311031cb7c5b00b85a9ee958b53e800ed9");
    const stale = buildMeshGraph({
      features: meshData.features.map((feature) => ({ ...feature, properties: {} })),
    });
    expect(buildGpxExport([{ ...day, route: resolve(stale) }], places, "ready").status).toBe("unavailable");
  }
);

it("flags the following ebb at the Nov 12 ETA and preserves NOAA's next slack", async () => {
  const { places, graph, data } = await benchmark();
  const route = findRoute(graph, origin, destination, 50);
  assert.isNotNull(route);
  const track = resolveRouteTrack(route, places, data.waypoints, data.passes, data.obstructions, mesh);
  const pass = data.passes.find((item) => item.id === "deception-pass");
  assert.isDefined(pass);
  vi.stubGlobal("fetch", async (url: URL) => {
    expect(url.searchParams.get("bin")).toBe("33");
    expect(url.searchParams.get("station")).toBe("PUG1701");
    const cp = url.searchParams.get("interval") === "6" ? [
      { Time: "2026-11-12 16:06", Velocity_Major: -4.60 },
      { Time: "2026-11-12 16:12", Velocity_Major: -4.67 },
    ] : [
      { Type: "slack", Time: "2026-11-12 13:43" },
      { Type: "ebb", Time: "2026-11-12 17:11", Velocity_Major: -5.02 },
      { Type: "slack", Time: "2026-11-12 20:06" },
    ];
    return Response.json({ current_predictions: { cp } });
  });
  const events = await new NoaaCurrentPredictions().predictions({
    station: pass.station, fromMs: Date.UTC(2026, 10, 12), toMs: Date.UTC(2026, 10, 13),
  });
  const [conditions] = buildDayConditions({
    tripDays: [{ dayNumber: 1, fromSlug: origin, toSlug: destination, source: "manual", route: track }],
    startDate: "2026-11-12", departureMinutes: 480, speedKnots: 6,
    locationsBySlug: places, waypoints: data.waypoints, passes: [pass],
    windField: createWindField([], []), currentsByPassId: new Map([[pass.id, events]]),
  });
  const result = conditions?.passes[0];
  assert.isDefined(result);
  expect(Math.round(result.transit.etaMinutes)).toBe(490);
  expect(result.advice?.signedKnots).toBeCloseTo(-4.65, 2);
  expect(result.advice?.setsWithYou).toBe(true);
  expect(result.advice?.verdict).toBe("dangerous");
  expect(result.advice?.nextSlack?.atMs).toBe(Date.UTC(2026, 10, 12, 20, 6));
  expect(currentAtMs(events, Date.UTC(2026, 10, 12, 18))).toBeNull();
});

it.each([2, 2.01, -2.01])("applies the absolute benchmark to %s kt", (speed) => {
  const events = [0, 360000].map((atMs) => ({
    atMs, type: speed > 0 ? "floodSample" as const : "ebbSample" as const, speedKnots: Math.abs(speed),
  }));
  const advice = transitAdviceAt(events, 60000, {
    boatSpeedKnots: 6, courseDegrees: 108, floodDirectionDegrees: 108, currentLimitKnots: 2,
  });
  expect(advice?.verdict).toBe(speed === 2 ? "fair" : "dangerous");
});

it("joins the two reviewed legs exactly at the bridge waypoint", async () => {
  const { places, graph, data } = await benchmark();
  const coordinates = (from: string, to: string) => {
    const route = findRoute(graph, from, to, 50);
    assert.isNotNull(route);
    const resolved = resolveRouteTrack(route, places, data.waypoints, data.passes, data.obstructions, mesh);
    const track = resolved.legs[0]?.track;
    assert.isDefined(track);
    expect(track.source).toBe("mesh");
    return track.coordinates;
  };
  const east = coordinates(origin, "deception_pass");
  const west = coordinates("deception_pass", destination);
  expect(east.at(-1)).toEqual(west[0]);
  expect([...east, ...west.slice(1)]).toEqual(coordinates(origin, destination));
});

it("keeps the bridge in the graph but out of overnight suggestions", async () => {
  const { graph } = await benchmark();
  expect(findRoute(graph, origin, "deception_pass", 50)).not.toBeNull();
  const stops = rankNextDestinations(graph, origin, { range: { minNm: 0, maxNm: 30 } });
  expect(stops.map((stop) => stop.slug)).toContain(destination);
  expect(stops.map((stop) => stop.slug)).not.toContain("deception_pass");
});

it("does not let a slack fill a missing sample or replace a simultaneous velocity", async () => {
  vi.stubGlobal("fetch", async (url: URL) => {
    const cp = url.searchParams.get("interval") === "6" ? [
      { Time: "2026-11-12 16:00", Velocity_Major: -1 },
      { Time: "2026-11-12 16:12", Velocity_Major: 0.02 },
    ] : [
      { Type: "slack", Time: "2026-11-12 16:06" },
      { Type: "slack", Time: "2026-11-12 16:12" },
    ];
    return Response.json({ current_predictions: { cp } });
  });
  const fromMs = Date.UTC(2026, 10, 12, 16);
  const events = await new NoaaCurrentPredictions().predictions({
    station: { source: "noaa", id: "PUG1701", bin: 33 }, fromMs, toMs: fromMs + 3600000,
  });
  expect(nextSlackAfter(events, fromMs)?.atMs).toBe(fromMs + 360000);
  for (const minute of [3, 6, 9]) {
    expect(currentAtMs(events, fromMs + minute * 60000)).toBeNull();
  }
  expect(currentAtMs(events, fromMs + 720000)).toBe(0.02);
});

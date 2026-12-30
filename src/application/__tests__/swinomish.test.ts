// @vitest-environment node
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterEach, assert, expect, it, vi } from "vitest";
import { loadDataset } from "@/adapters/inbound/next/load-dataset";
import { buildMeshGraph, type MeshFeatureCollection } from "@ivanoats/water-routing";
import { crossingNote } from "@/domain/obstruction";
import { passTransitsForDay } from "@/domain/pass-transit";
import { buildGpxExport } from "../gpx-export";
import { laConnerExitFor } from "../../../scripts/mesh/swinomish";
import { resolveRouteTrack } from "../resolve-route-track";
import { buildRouteGraph, findRoute, shortestDistancesFrom } from "../route-graph";

const meshData: MeshFeatureCollection = JSON.parse(readFileSync("public/data/salish-mesh.json", "utf8"));
const mesh = buildMeshGraph(meshData);
const laConner = "la_conner";
const oakHarbor = "oak_harbor";

afterEach(() => vi.unstubAllEnvs());

async function benchmark() {
  vi.stubEnv("SCRAPED_DATA_DIR", "e2e/fixtures/dataset");
  const loaded = await loadDataset();
  // The fixture lacks these two. Without positions the graph cannot place
  // Highway 20 on a leg, and the mesh cannot resolve a track.
  const extra = [
    { slug: "lopez_island", name: "Lopez Island", region: "US" as const, lat: 48.52223055555555, lon: -122.91690555555556 },
    { slug: "coupeville", name: "Coupeville", region: "US" as const, lat: 48.222975000000005, lon: -122.688125 },
  ];
  const data = { ...loaded, locations: [...loaded.locations, ...extra] };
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
    expect(Math.round(transit.etaMinutes)).toBe(fromSlug === laConner ? 518 : 608);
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
      // The north end is no way round: the cable at Highway 20 is lower still.
      { ...edge("lopez_island", laConner, 26.6), via: ["Thatcher Pass", "Guemes Channel"] },
      edge("lopez_island", oakHarbor, 37.3),
    ], data);
    const stops = (mast: number) => findRoute(graph, laConner, oakHarbor, mast)?.legs.map((leg) => leg.to);
    expect(stops(72)).toEqual([oakHarbor]);
    expect(stops(73)).toBeUndefined();
  }
);

it.each([[laConner, "lopez_island"], ["lopez_island", laConner]])(
  "distinguishes the southern and northern passages from %s to %s",
  async (from, to) => {
    const { data } = await benchmark();
    // Listed as published, from Lopez, so the via points stay in order.
    const south = { from: "lopez_island", to: laConner, via: ["Middle Channel", "Deception Pass"], nm: 28.3, hrMin: "4:03", routeUrl: "" };
    const north = { ...south, via: ["Thatcher Pass", "Guemes Channel"], nm: 26.6 };
    const southOnly = buildRouteGraph([south], data);
    expect(findRoute(southOnly, from, to, 72)?.legs[0]?.obstructionIds).toContain("rainbow-bridge");
    expect(findRoute(southOnly, from, to, 73)).toBeNull();
    const both = buildRouteGraph([south, north], data);
    const chosen = (mast: number) => findRoute(both, from, to, mast)?.legs[0];
    expect(chosen(68)?.via).toEqual(north.via); // 71 ft with masthead margin
    expect(chosen(68)?.obstructionIds).toEqual(["swinomish-highway-20", "swinomish-rr-bridge"]);
    expect(chosen(69)?.via).toEqual(south.via);
    expect(chosen(72)?.via).toEqual(south.via);
    expect(chosen(73)).toBeUndefined();
  }
);

it.each([
  ["blakely_island_marina", 21.7, "Sinclair Is."],
  ["deer_harbor", 28.2, "Thatcher Pass"],
  ["rosario", 25, "Obstruction Pass"],
  ["sidney", 43.6, "Thatcher Pass"],
])("checks Highway 20 on the northern passage to %s", async (to, nm, via) => {
  const { data } = await benchmark();
  const graph = buildRouteGraph([{ from: laConner, to, nm, hrMin: "4:00", via: [via], routeUrl: "" }], data);
  expect(findRoute(graph, laConner, to, 68)?.legs[0]?.obstructionIds).toContain("swinomish-highway-20");
  expect(findRoute(graph, laConner, to, 69)).toBeNull();
});

it("keeps every line through Swinomish Channel on the charted points", () => {
  const lines = meshData.features.flatMap(({ geometry, properties }) =>
    geometry.type === "LineString" ? [{ id: properties.id, points: geometry.coordinates }] : []);
  const channel = lines.find(({ id }) => id === "swinomish-channel")?.points;
  assert.isDefined(channel);
  // Pin the geometry screened in docs/gpx-route-verification.md.
  expect(createHash("sha256").update(JSON.stringify(channel)).digest("hex"))
    .toBe("bf51cf633c5d20b9e4424ee555e8bb439af3ec06976c9de64d1409151b907e7f");
  const charted = new Set(channel.map(String));
  const strays = lines.flatMap(({ points }) => points)
    .filter(([lon, lat]) => lon > -122.53 && lon < -122.49 && lat > 48.376 && lat < 48.476)
    .filter((point) => !charted.has(String(point)));
  expect(strays).toEqual([]);
});

it.each([
  ["lopez_island", "north", 26.6, ["Thatcher Pass", "Guemes Channel"], "-122.55652,48.51244"],
  ["coupeville", "south", 17.4, [], "-122.55,48.264"],
])("resolves the leg to %s through the %s end of the charted channel", async (to, _end, nm, via, exit) => {
  const { data, places } = await benchmark();
  const graph = buildRouteGraph([{ from: to, to: laConner, nm, hrMin: "3:00", via, routeUrl: "" }], data);
  const route = findRoute(graph, laConner, to, 50);
  assert.isNotNull(route);
  const resolved = resolveRouteTrack(route, places, data.waypoints, data.passes, data.obstructions, mesh);
  const track = resolved.legs[0]?.track;
  expect(track?.source).toBe("mesh");
  expect(track?.coordinates.map(String)).toContain(exit);
  const leg = resolved.legs[0];
  assert.isDefined(leg);
  const notes = data.obstructions
    .filter(({ id }) => leg.obstructionIds?.includes(id))
    .flatMap((span) => crossingNote(span, leg) ?? []);
  expect(notes.join(" ")).toContain(_end === "south" ? "Check depth" : "Swing bridge");
  const transit = passTransitsForDay({
    route: resolved, locationsBySlug: places, waypoints: data.waypoints,
    passes: data.passes, departureMinutes: 480, speedKnots: 6,
  }).find((item) => item.pass.id === "swinomish-channel");
  if (_end === "south") {
    expect(transit?.timingPoint).toBe("south entrance");
    expect(transit?.etaMinutes).toBeCloseTo(518.23, 1);
  } else {
    expect(transit?.timingPoint).toBeUndefined();
  }
});

it("rejects lines through the cut from a mesh that predates the charted channel", async () => {
  const { data, places } = await benchmark();
  const route = { totalNm: 17.4, totalHrMin: "3:00", legs: [
    { from: laConner, to: "coupeville", nm: 17.4, hrMin: "3:00", via: [], obstructionIds: ["rainbow-bridge"] },
  ] };
  // The old raster line: same ends and bridge, but cutting the bends.
  const old = buildMeshGraph({ features: [{
    properties: {},
    geometry: { type: "LineString", coordinates: [
      [-122.4969, 48.40072], [-122.4975, 48.388], [-122.4995, 48.372],
      [-122.55, 48.264], [-122.688125, 48.222975],
    ] },
  }] });
  const resolve = (graph: typeof mesh) =>
    resolveRouteTrack(route, places, data.waypoints, [], data.obstructions, graph).legs[0]?.track?.source;
  expect(resolve(mesh)).toBe("mesh");
  expect(resolve(old)).toBe("approximate");
});

it("asks for a channel end before tracing a new La Conner leg", () => {
  expect(() => laConnerExitFor(laConner, "somewhere_new")).toThrow("Choose the end");
  expect(laConnerExitFor("somewhere_new", laConner)).toBeNull();
});

it.each([
  { port: "port_angeles", nm: 51.4, published: 46, back: [956, 897],
    digest: "0ca1d4d1bf9f35e53b978f9db77d65470c52a5a93127aa2c8998124c891e7c98" },
  { port: "victoria", nm: 43.6, published: 41.1, back: [877, 818],
    digest: "226359c75f417320414a471d2a8ec1bb90c0535377fcd5c0cb33031f941ee059" },
])("keeps both directions to $port north of Deception Island", async ({ port, nm, published, back, digest }) => {
  const { data, places } = await benchmark();
  const edge = (from: string, to: string, length: number) =>
    ({ from, to, nm: length, hrMin: "6:00", via: [], routeUrl: "" });
  const graph = buildRouteGraph([
    edge(laConner, port, published),
    edge(laConner, "cornet_bay", 8.6),
    edge("cornet_bay", port, 33.2),
  ], data);
  for (const [fromSlug, toSlug] of [[laConner, port], [port, laConner]] as const) {
    const route = findRoute(graph, fromSlug, toSlug, 50);
    assert.isNotNull(route);
    expect(route.totalNm).toBe(nm);
    expect(shortestDistancesFrom(graph, fromSlug, 50).get(toSlug)).toBe(nm);
    expect(route.legs).toHaveLength(1);
    expect(route.legs[0]?.obstructionIds?.toSorted()).toEqual(["deception-pass-bridge", "rainbow-bridge"]);
    expect(findRoute(graph, fromSlug, toSlug, 73)).toBeNull();
    const resolved = resolveRouteTrack(route, places, data.waypoints, data.passes, data.obstructions, mesh);
    const transits = passTransitsForDay({
      route: resolved, locationsBySlug: places, waypoints: data.waypoints,
      passes: data.passes, departureMinutes: 480, speedKnots: 6,
    });
    const minutes = ["swinomish-channel", "deception-pass"].map((id) =>
      Math.round(transits.find((t) => t.pass.id === id)?.etaMinutes ?? -1));
    expect(minutes).toEqual(fromSlug === laConner ? [518, 578] : back);
    const day = { dayNumber: 1, fromSlug, toSlug, source: "manual" as const, route: resolved };
    const result = buildGpxExport([day], places, "ready");
    if (result.status !== "ready") throw new Error(result.reason);
    const points = result.routes[0]?.points.map((point) => point.coordinates);
    assert.isDefined(points);
    const ordered = fromSlug === laConner ? points : points.toReversed();
    expect(createHash("sha256").update(JSON.stringify(ordered)).digest("hex")).toBe(digest);
    const stale = buildMeshGraph({ features: meshData.features.filter((f) => !f.properties.reviewed) });
    const fallback = resolveRouteTrack(route, places, data.waypoints, data.passes, data.obstructions, stale);
    expect(buildGpxExport([{ ...day, route: fallback }], places, "ready").status).toBe("unavailable");
  }
});

it("ends Victoria lines outside the breakwater in both the spur and published edges", () => {
  const approaches = meshData.features.filter(({ properties }) =>
    properties.to === "victoria" || properties.slug === "victoria" && properties.kind === "spur");
  expect(approaches.length).toBeGreaterThan(1);
  for (const { geometry } of approaches) {
    expect(geometry.coordinates.at(-1)).toEqual([-123.39951, 48.4124]);
  }
});

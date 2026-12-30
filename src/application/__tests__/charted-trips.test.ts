// @vitest-environment node
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { assert, expect, it } from "vitest";
import { createComposition } from "@/composition-root";
import type { Location } from "@/domain/location";
import { buildMeshGraph, type MeshFeatureCollection } from "@ivanoats/water-routing";
import { buildGpxExport } from "../gpx-export";
import { buildRouteGraph, rankNextDestinations } from "../route-graph";

const read = (name: string) => JSON.parse(readFileSync(`public/data/${name}.json`, "utf8"));
const collection: MeshFeatureCollection = read("salish-mesh");
const mesh = buildMeshGraph(collection);
const fixes: Location[] = read("location-fixes");
const locations = collection.features.flatMap(({ properties, geometry }) => {
  if (properties.kind !== "harbour" || properties.region !== "US" || geometry.type !== "Point") return [];
  const slug = String(properties.slug);
  const [lon, lat] = geometry.coordinates;
  const fix = fixes.find((place) => place.slug === slug);
  return [fix ?? { slug, name: slug, region: "US" as const, lon, lat }];
});
const places = new Map(locations.map((p) => [p.slug, p]));
const hop = (from: string, to: string, nm: number, via: string[] = []) =>
  ({ from, to, nm, via, hrMin: "1:00", routeUrl: "" });

// Retain the competing paths so a blocked shortcut has to produce a
// real detour, and the day picker has to reject an apparently viable hop.
const edges = [
  hop("kingston", "blake_island", 15.6),
  hop("kingston", "edmonds", 4.6),
  hop("port_hadlock", "port_ludlow", 8.4, ["Port Townsend Canal"]),
  hop("port_hadlock", "port_townsend", 4.5),
  hop("port_townsend", "sandy_hook", 21.6),
  hop("sandy_hook", "port_ludlow", 13.5),
  hop("port_townsend", "orcas", 34.1),
  hop("edmonds", "shilshole", 8),
  hop("shilshole", "sandy_hook", 14.8),
  hop("shilshole", "narrows_marina", 27.6),
  hop("narrows_marina", "longbranch", 9.9),
  hop("shilshole", "gig_harbor", 23.7, ["Colvos Passage"]),
  hop("gig_harbor", "longbranch", 15.2),
  hop("shilshole", "oak_harbor", 41.1),
];
const data = {
  locations, edges, obstructions: read("obstructions"), passes: read("passes"),
  waypoints: read("waypoints"), windZones: [],
};
const planner = createComposition(data);
const trip = (startSlug: string, firstDestinationSlug: string, mastHeightFeet: number) => ({
  startSlug, firstDestinationSlug, mastHeightFeet, endSlug: null, days: 1,
  range: { minNm: 25, maxNm: 55 }, overrides: new Map<number, string>(),
});

// Pin the entire NOAA-screened GPX geometry, including the harbour ends.
// The published Orcas leg has no via. Forcing Deception Pass tests a
// different case which correctly disables export.
const checked = [
  { from: "kingston", to: "blake_island", mast: 50, bridges: [],
    digest: "3b95973340526e590f25b68ab4985a2d0f14351cd989f4bb9d29b83c45a06b65" },
  { from: "kingston", to: "edmonds", mast: 50, bridges: [],
    digest: "29a62bbcb0d5efe66323621ba7e63bd45c53222970908dd4a14b7350e2053a0f" },
  { from: "shilshole", to: "longbranch", mast: 176, bridges: ["tacoma-narrows-bridge"],
    digest: "756ba03e6f2f42ac8d4bc01eb529638df3fc044af9cceb7b44f1d5783b2b8d32" },
  { from: "port_hadlock", to: "port_ludlow", mast: 54, bridges: ["port-townsend-canal"],
    digest: "7c6008681a54b549dbf5e31a181aeaf6c69c2076e963d161f14b0521ac148e5b" },
  { from: "port_hadlock", to: "port_ludlow", mast: 55, bridges: [],
    digest: "0e9fd33e124387a2ed8c6eabfcc4f2a0c371b5c3091eb564a86dad9c7577ea7c" },
  { from: "port_townsend", to: "port_ludlow", mast: 54, bridges: ["port-townsend-canal"],
    digest: "458bffc8267d7796e2601bef0c08487c2029e0c56b310358185b05fc5583d019" },
  { from: "port_townsend", to: "port_ludlow", mast: 55, bridges: [],
    digest: "62dcba7e2844015870791ac7ef6abf591f27e2345e2dd647b3f4eb0a0f183308" },
  { from: "port_townsend", to: "orcas", mast: 50, bridges: [],
    digest: "2909c9846f6d565d14f6b275219263608e1b98f1524978b423fdda26b7bc39c1" },
  { from: "edmonds", to: "shilshole", mast: 185, bridges: [],
    digest: "59bb9526feebd8f33d0b3b07f6ab35f806fa1a4e61d8a9cc872c2df4590fa14b" },
  { from: "shilshole", to: "oak_harbor", mast: 185, bridges: [],
    digest: "0ea59458256752b389636b5bac82487d1c738a5b15ce2faa38b222502a3c6dd6" },
];
for (const { from, to, mast, bridges, digest } of checked) {
  it.each([[from, to], [to, from]])(`exports %s to %s at ${mast} ft`, (a, b) => {
    const days = planner.planTrip(trip(a, b, mast), mesh);
    const result = buildGpxExport(days, places, "ready");
    if (result.status !== "ready") throw new Error(result.reason);
    expect(days[0]?.route?.legs.flatMap((leg) => leg.obstructionIds)).toEqual(bridges);
    const points = result.routes[0]?.points.map((p) => p.coordinates);
    assert.isDefined(points);
    const ordered = a === from ? points : points.toReversed();
    expect(createHash("sha256").update(JSON.stringify(ordered)).digest("hex")).toBe(digest);
  });
}

it.each([["shilshole", "longbranch"], ["longbranch", "shilshole"]])(
  "labels both offshore approaches on the GPX from %s to %s", (from, to) => {
    const days = planner.planTrip(trip(from, to, 50), mesh);
    const result = buildGpxExport(days, places, "ready");
    if (result.status !== "ready") throw new Error(result.reason);
    const points = result.routes[0]?.points;
    assert.isDefined(points);
    const ordered = from === "shilshole" ? points : points.toReversed();
    expect(ordered.filter((point) => point.name).slice(1)).toEqual([
      { name: "Narrows Marina (offshore approach)", coordinates: [-122.565, 47.2495] },
      { name: "Longbranch, Filucy Bay (offshore approach)", coordinates: [-122.75, 47.209] },
    ]);
    expect(ordered.at(-1)?.coordinates).toEqual([-122.75, 47.209]);
  }
);

it.each([["shilshole", "longbranch"], ["longbranch", "shilshole"]])(
  "applies the Tacoma Narrows clearance to every path from %s to %s", (from, to) => {
    const [lower] = planner.planTrip(trip(from, to, 176), mesh);
    expect(lower?.route?.legs.flatMap((leg) => leg.obstructionIds)).toEqual(["tacoma-narrows-bridge"]);
    for (const mast of [177, 185]) {
      const days = planner.planTrip(trip(from, to, mast), mesh);
      expect(days[0]?.route).toBeNull();
      expect(buildGpxExport(days, places, "ready").status).toBe("unavailable");
    }
  }
);

it("skips the apparently reachable Gig Harbor shortcut when changing day two", () => {
  const input = { ...trip("edmonds", "shilshole", 185), days: 2, overrides: new Map([[2, "port_hadlock"]]) };
  const ranked = rankNextDestinations(buildRouteGraph(edges, data), "shilshole", input);
  expect(ranked.slice(0, 3).map(({ slug }) => slug)).toEqual(["port_hadlock", "longbranch", "oak_harbor"]);
  const next = planner.nextDestination(input, 2, mesh);
  expect(next).toBe("oak_harbor");
  assert.isNotNull(next);
  const days = planner.planTrip({ ...input, overrides: new Map([[2, next]]) }, mesh);
  expect(days.map((day) => day.toSlug)).toEqual(["shilshole", "oak_harbor"]);
  expect(buildGpxExport(days, places, "ready").status).toBe("ready");
});

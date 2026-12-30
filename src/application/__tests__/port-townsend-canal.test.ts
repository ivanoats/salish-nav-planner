// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createComposition } from "@/composition-root";
import { projectOntoPolyline } from "@ivanoats/water-routing";
import type { Location } from "@/domain/location";
import { buildMeshGraph, type MeshFeatureCollection } from "@ivanoats/water-routing";
import type { RouteEdge } from "@/domain/route";
import { portTownsendCanal } from "../../../scripts/mesh/port-townsend-canal";

const read = (name: string) => JSON.parse(readFileSync(`public/data/${name}`, "utf8"));
const collection: MeshFeatureCollection = read("salish-mesh.json");
const mesh = buildMeshGraph(collection);
const obstructions = read("obstructions.json");
const bridge = obstructions.find(({ id }: { id: string }) => id === "port-townsend-canal");

const offBridge = (line: readonly (readonly [number, number])[]) =>
  projectOntoPolyline(bridge, line.map(([lon, lat]) => ({ lon, lat })))?.offsetNm ?? Infinity;

const lines = collection.features.flatMap(({ properties, geometry }) =>
  geometry.type === "LineString" ? [{ id: properties.id, line: geometry.coordinates }] : []);

const port = (slug: string, lat: number, lon: number): Location =>
  ({ slug, name: slug, region: "US", lat, lon });
const locations = [
  port("port_hadlock", 48.03168, -122.74529),
  port("port_townsend", 48.10645, -122.771),
  port("port_ludlow", 47.92162, -122.68616),
  port("sequim", 48.06439, -123.03863),
  port("shilshole", 47.6815, -122.4075),
  port("orcas", 48.59697, -122.94464),
  port("victoria", 48.4225, -123.3705),
];

const legFor = (edge: Pick<RouteEdge, "from" | "to" | "nm" | "via">, mastHeightFeet: number) => {
  const planner = createComposition({
    locations, obstructions,
    edges: [{ ...edge, hrMin: "1:00", routeUrl: "" }],
    waypoints: read("waypoints.json"), passes: read("passes.json"), windZones: [],
  });
  const [day] = planner.planTrip({
    startSlug: edge.from, firstDestinationSlug: edge.to, endSlug: null, days: 1,
    range: { minNm: 0, maxNm: 200 }, overrides: new Map(), mastHeightFeet,
  }, mesh);
  return day?.route?.legs[0];
};

describe("the Port Townsend Canal line", () => {
  it("is in the network exactly as drawn from the chart", () => {
    expect(lines.find(({ id }) => id === "port-townsend-canal")?.line).toEqual(portTownsendCanal);
  });

  it("is the only line under the bridge", () => {
    expect(lines.filter(({ line }) => offBridge(line) <= 0.25).map(({ id }) => id))
      .toEqual(["port-townsend-canal"]);
  });
});

describe("charted dangers near the canal", () => {
  const metresFrom = (lat: number, lon: number) =>
    Math.min(...lines.map(({ line }) => 1852 *
      (projectOntoPolyline({ lat, lon }, line.map(([x, y]) => ({ lon: x, lat: y })))?.offsetNm ?? Infinity)));

  it("keeps every line 120 m from the wreck in Port Townsend Bay", () => {
    expect(metresFrom(48.09167, -122.75835)).toBeGreaterThan(120);
  });

  it("keeps every line 250 m from the middle of Colvos Rocks", () => {
    expect(metresFrom(47.9503, -122.669)).toBeGreaterThan(250);
  });
});

describe.each([
  { from: "port_hadlock", to: "port_ludlow", nm: 9, via: ["Port Townsend Canal"] },
  { from: "port_ludlow", to: "port_hadlock", nm: 9, via: ["Port Townsend Canal"] },
  { from: "port_townsend", to: "port_ludlow", nm: 13, via: [] },
  { from: "port_ludlow", to: "port_townsend", nm: 13, via: [] },
])("$from to $to", (edge) => {
  it.each([50, 54])("goes through the canal with a %s ft mast", (mast) => {
    const leg = legFor(edge, mast);
    expect(leg?.track?.source).toBe("mesh");
    expect(leg?.obstructionIds).toEqual(["port-townsend-canal"]);
    expect(offBridge(leg?.track?.coordinates ?? [])).toBeLessThan(0.25);
  });

  it.each([55, 60])("never goes under the bridge with a %s ft mast", (mast) => {
    const leg = legFor(edge, mast);
    expect(leg?.obstructionIds ?? []).not.toContain("port-townsend-canal");
    expect(offBridge(leg?.track?.coordinates ?? [])).toBeGreaterThan(0.25);
  });
});

it("takes a tall rig from Port Ludlow to Sequim round Marrowstone Island", () => {
  const edge = { from: "port_ludlow", to: "sequim", nm: 29.5, via: [] };
  expect(legFor(edge, 50)?.obstructionIds).toEqual(["port-townsend-canal"]);
  const leg = legFor(edge, 60);
  expect(leg?.obstructionIds).toEqual([]);
  expect(leg?.track?.source).toBe("mesh");
  expect(Math.max(...(leg?.track?.coordinates ?? []).map(([lon]) => lon))).toBeGreaterThan(-122.67);
});

it("reads Port Townsend as a passage off Point Wilson, not a trip down the canal", () => {
  const leg = legFor({ from: "shilshole", to: "victoria", nm: 66.6, via: ["Port Townsend"] }, 50);
  expect(leg?.track?.source).toBe("mesh");
  expect(leg?.obstructionIds).toEqual([]);
});

it.each([["port_townsend", "orcas"], ["orcas", "port_townsend"]])(
  "does not go under Deception Pass Bridge and back from %s to %s",
  (from, to) => {
    const leg = legFor({ from, to, nm: 34.1, via: ["Deception Pass"] }, 50);
    expect(leg?.track?.source).toBe("approximate");
  }
);

// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createComposition } from "@/composition-root";
import { projectOntoPolyline } from "@ivanoats/water-routing";
import type { Location } from "@/domain/location";
import { buildMeshGraph, type MeshFeatureCollection } from "@ivanoats/water-routing";
import { deceptionWestJoin } from "../../../scripts/mesh/deception-west";

const read = (name: string) => JSON.parse(readFileSync(`public/data/${name}`, "utf8"));
const collection: MeshFeatureCollection = read("salish-mesh.json");
const mesh = buildMeshGraph(collection);
const obstructions = read("obstructions.json");
const bridge = obstructions.find(({ id }: { id: string }) => id === "deception-pass-bridge");

const nmFromBridge = (line: readonly (readonly [number, number])[]) =>
  projectOntoPolyline(bridge, line.map(([lon, lat]) => ({ lon, lat })))?.offsetNm ?? Infinity;

const port = (slug: string, lat: number, lon: number): Location =>
  ({ slug, name: slug, region: "US", lat, lon });
const locations = [
  port("anacortes", 48.512, -122.593),
  port("port_townsend", 48.10645, -122.771),
  port("shilshole", 47.6815, -122.4075),
  port("sucia", 48.75164, -122.90223),
];

const legBetween = (from: string, to: string, nm: number, via: string[] = []) => {
  const planner = createComposition({
    locations, obstructions,
    edges: [{ from, to, nm, via, hrMin: "1:00", routeUrl: "" }],
    waypoints: read("waypoints.json"), passes: read("passes.json"), windZones: [],
  });
  const [day] = planner.planTrip({
    startSlug: from, firstDestinationSlug: to, endSlug: null, days: 1,
    range: { minNm: 0, maxNm: 200 }, overrides: new Map(), mastHeightFeet: 50,
  }, mesh);
  return day?.route?.legs[0];
};

describe("the join west of Deception Pass", () => {
  it("is in the network exactly as checked on the chart", () => {
    const line = collection.features.find(({ properties }) => properties.id === "deception-west");
    expect(line?.geometry.coordinates).toEqual(deceptionWestJoin);
  });

  it("stays over a mile from the bridge", () => {
    expect(nmFromBridge(deceptionWestJoin)).toBeGreaterThan(1);
  });

  it.each([["port_townsend", "anacortes"], ["anacortes", "port_townsend"]])(
    "takes %s to %s by water without going near the bridge", (from, to) => {
      const leg = legBetween(from, to, 30.7);
      expect(leg?.track?.source).toBe("mesh");
      expect(nmFromBridge(leg?.track?.coordinates ?? [])).toBeGreaterThan(1);
      expect(leg?.obstructionIds).toEqual([]);
    }
  );

  // The join made the way outside Whidbey Island shorter, so these depend on
  // the Lawrence Point marker being off the point itself.
  it.each([["shilshole", "sucia"], ["sucia", "shilshole"]])(
    "still takes %s to %s through the pass when the leg names it", (from, to) => {
      const leg = legBetween(from, to, 76.8, ["Deception Pass", "Lawrence Pt."]);
      expect(leg?.track?.source).toBe("mesh");
      expect(leg?.obstructionIds).toEqual(["deception-pass-bridge"]);
    }
  );
});

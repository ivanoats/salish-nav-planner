// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createComposition } from "@/composition-root";
import type { Location } from "@/domain/location";
import type { LonLat } from "@/domain/route-line";
import { buildMeshGraph, type MeshFeatureCollection } from "@ivanoats/water-routing";
import { isClear } from "../../../scripts/mesh/bridged-waters";

const read = (name: string) => JSON.parse(readFileSync(`public/data/${name}`, "utf8"));
const collection: MeshFeatureCollection = read("salish-mesh.json");
const mesh = buildMeshGraph(collection);

const fixes = new Map<string, { lat: number; lon: number }>(
  read("location-fixes.json").map((fix: { slug: string; lat: number; lon: number }) => [fix.slug, fix]));
const port = (slug: string, lat: number, lon: number): Location => ({ slug, name: slug, region: "US", lat, lon });
const southPark = fixes.get("south_park")!;
const locations = [
  port("shilshole", 47.67754, -122.41116),
  port("kirkland", 47.67404, -122.20933),
  port("union_bay", 47.64779, -122.28948),
  port("coulon_beach", 47.5057, -122.2031),
  port("bell_street_marina", 47.60907, -122.3465),
  port("south_park", southPark.lat, southPark.lon),
  port("jarrell", 47.2833, -122.88759),
  port("boston_harbor", 47.1419, -122.90302),
  port("steilacoom", 47.17327, -122.60284),
  port("chambers_creek", 47.18545, -122.58263),
];

const legBetween = (from: string, to: string, nm: number, mastHeightFeet: number, via: string[] = [], draftFeet?: number) => {
  const planner = createComposition({
    locations, edges: [{ from, to, nm, via, hrMin: "1:00", routeUrl: "" }],
    waypoints: read("waypoints.json"), passes: read("passes.json"),
    obstructions: read("obstructions.json"), windZones: [],
  });
  const [day] = planner.planTrip({
    startSlug: from, firstDestinationSlug: to, endSlug: null, days: 1,
    range: { minNm: 0, maxNm: 200 }, overrides: new Map(), mastHeightFeet, draftFeet,
  }, mesh);
  return day?.route?.legs[0];
};

const duwamish = [
  "west-seattle-bridge", "spokane-street-swing-bridge", "duwamish-rr-bridge",
  "first-avenue-south-bridge", "south-park-bridge",
];
const shipCanalBridges = [
  "salmon-bay-rr-bridge", "ballard-bridge", "fremont-bridge", "aurora-bridge",
  "ship-canal-bridge", "university-bridge", "montlake-bridge",
];

describe("waters where bridges decide the way", () => {
  it("draws no line through pontoons, over Harbor Island or over Eastlake", () => {
    const crossing = collection.features.filter(({ geometry }) =>
      geometry.type === "LineString" && !isClear(geometry.coordinates as LonLat[]));
    expect(crossing.map(({ properties }) => properties?.id)).toEqual([]);
  });

  it.each([["bell_street_marina", "south_park"], ["south_park", "bell_street_marina"]])(
    "takes %s to %s through the drawbridges of the Duwamish", (from, to) => {
      const leg = legBetween(from, to, 4.8, 60);
      expect(leg?.track?.source).toBe("mesh");
      expect(leg?.obstructionIds).toEqual(duwamish);
    });

  it("keeps South Park open at a 6 ft draft, with a warning", () => {
    const leg = legBetween("bell_street_marina", "south_park", 4.8, 50, [], 6);
    expect(leg?.track?.source).toBe("mesh");
    expect(leg?.shallows).not.toEqual([]);
  });

  it("has only the high West Seattle Bridge fixed on the Duwamish", () => {
    const spans: { id: string; opens: boolean }[] = read("obstructions.json");
    expect(spans.filter(({ id, opens }) => duwamish.includes(id) && !opens).map(({ id }) => id))
      .toEqual(["west-seattle-bridge"]);
  });

  it.each([["shilshole", "kirkland"], ["kirkland", "shilshole"]])(
    "takes %s to %s down the Ship Canal under all seven bridges", (from, to) => {
      const leg = legBetween(from, to, 11, 60, ["Ballard Locks"]);
      expect(leg?.track?.source).toBe("mesh");
      expect(leg?.obstructionIds).toEqual(shipCanalBridges);
    });

  it("takes a 50 ft mast to the south lake by the East Channel", () => {
    expect(legBetween("union_bay", "coulon_beach", 9.9, 50)?.obstructionIds)
      .toEqual(["evergreen-point-bridge-east", "east-channel-bridge"]);
  });

  it("stops a mast that the Chambers Bay lift bridge does not rise far enough for", () => {
    const leg = legBetween("steilacoom", "chambers_creek", 1.2, 45);
    expect(leg?.track?.source).toBe("mesh");
    expect(leg?.obstructionIds).toEqual(["chambers-bay-rr-bridge"]);
    expect(legBetween("steilacoom", "chambers_creek", 1.2, 60)?.track?.source).not.toBe("mesh");
  });

  it("lets a low boat through Pickering Passage and stops a tall one", () => {
    expect(legBetween("boston_harbor", "jarrell", 10.7, 20)?.obstructionIds).toEqual(["harstine-island-bridge"]);
    expect(legBetween("boston_harbor", "jarrell", 10.7, 50)?.track?.source).not.toBe("mesh");
  });
});

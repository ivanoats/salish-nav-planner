// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createComposition } from "@/composition-root";
import type { Location } from "@/domain/location";
import { buildMeshGraph, type MeshFeatureCollection } from "@ivanoats/water-routing";
import type { LonLat } from "@/domain/route-line";

const read = (name: string) => JSON.parse(readFileSync(`public/data/${name}`, "utf8"));
const collection: MeshFeatureCollection = read("salish-mesh.json");
const mesh = buildMeshGraph(collection);

/**
 * Marks with drying flats east of them, from US5SEAPJ, US5SEAPI, US5SEARI and
 * US5SEASI. Nothing may pass between a mark and `eastTo` on its latitude.
 */
const marks = [
  { name: "Skagit Bay Buoy 6", lon: -122.51136, lat: 48.32504, eastTo: -122.45 },
  { name: "Skagit Bay Buoy 8", lon: -122.52314, lat: 48.33208, eastTo: -122.45 },
  { name: "Skagit Bay Lighted Buoy 10", lon: -122.53459, lat: 48.34001, eastTo: -122.45 },
  { name: "Skagit Bay Buoy 12", lon: -122.5492, lat: 48.35112, eastTo: -122.45 },
  { name: "Seal Rocks Light 14", lon: -122.56324, lat: 48.37378, eastTo: -122.53 },
  { name: "Saddlebag Island Light 7", lon: -122.55918, lat: 48.53522, eastTo: -122.48 },
  { name: "Padilla Bay Lighted Buoy 5", lon: -122.57451, lat: 48.55877, eastTo: -122.48 },
];

const passesEastOf = ({ lon, lat, eastTo }: (typeof marks)[number], line: readonly LonLat[]) =>
  line.slice(1).some((to, index) => {
    const from = line[index] as LonLat;
    if ((from[1] < lat) === (to[1] < lat)) return false;
    const crossing = from[0] + ((lat - from[1]) / (to[1] - from[1])) * (to[0] - from[0]);
    return crossing > lon && crossing < eastTo;
  });

const port = (slug: string, lat: number, lon: number): Location =>
  ({ slug, name: slug, region: "US", lat, lon });
const locations = [
  port("boston_harbor", 47.1419, -122.90302),
  port("jarrell", 47.2833, -122.88759),
  port("point_roberts", 48.97331, -123.0645),
  { ...port("steveston", 49.12403, -123.19342), region: "CA" as const },
  port("anacortes", 48.512, -122.593),
  port("matia", 48.74848, -122.84285),
  port("oak_harbor", 48.277, -122.6495),
  port("rosario", 48.64659, -122.87057),
];

const trackBetween = (from: string, to: string, nm: number, via: string[], mastHeightFeet = 50) => {
  const planner = createComposition({
    locations, edges: [{ from, to, nm, via, hrMin: "1:00", routeUrl: "" }],
    waypoints: read("waypoints.json"), passes: read("passes.json"),
    obstructions: read("obstructions.json"), windZones: [],
  });
  const [day] = planner.planTrip({
    startSlug: from, firstDestinationSlug: to, endSlug: null, days: 1,
    range: { minNm: 0, maxNm: 200 }, overrides: new Map(), mastHeightFeet,
  }, mesh);
  return day?.route?.legs[0]?.track;
};

describe("marked channels beside drying flats", () => {
  it("catches the old line east of the Skagit Bay buoys", () => {
    const old: LonLat[] = [[-122.4988, 48.31969], [-122.54877, 48.3549]];
    expect(marks.filter((mark) => passesEastOf(mark, old)).map(({ name }) => name)).toEqual([
      "Skagit Bay Buoy 6", "Skagit Bay Buoy 8", "Skagit Bay Lighted Buoy 10", "Skagit Bay Buoy 12",
    ]);
  });

  it.each(marks)("keeps every line on the channel side of $name", (mark) => {
    const wrong = collection.features.filter(({ geometry }) =>
      geometry.type === "LineString" && passesEastOf(mark, geometry.coordinates));
    expect(wrong.map(({ properties }) => properties.id)).toEqual([]);
  });

  it.each([
    ["oak_harbor", "rosario", 35.8, ["Deception Pass"]],
    ["rosario", "oak_harbor", 35.8, ["Deception Pass"]],
    ["anacortes", "matia", 20.4, []],
    ["matia", "anacortes", 20.4, []],
  ])("draws %s to %s in the channel", (from, to, nm, via) => {
    const track = trackBetween(from, to, nm, via);
    expect(track?.source).toBe("mesh");
    expect(marks.filter((mark) => passesEastOf(mark, track?.coordinates ?? []))).toEqual([]);
  });
});

describe("channels the harbour lines alone got wrong", () => {
  const inBox = (line: readonly LonLat[], [west, south, east, north]: readonly [number, number, number, number]) =>
    line.filter(([lon, lat]) => lon > west && lon < east && lat > south && lat < north);

  it.each([["boston_harbor", "jarrell"], ["jarrell", "boston_harbor"]])(
    "takes %s to %s up Pickering Passage without turning into Hammersley Inlet", (from, to) => {
      const track = trackBetween(from, to, 10.7, [], 25);
      expect(track?.source).toBe("mesh");
      expect(inBox(track?.coordinates ?? [], [-122.94, 47.23, -122.91, 47.29])).not.toEqual([]);
      expect(inBox(track?.coordinates ?? [], [-123.1, 47.19, -122.937, 47.215])).toEqual([]);
    }
  );

  it.each([["point_roberts", "steveston"], ["steveston", "point_roberts"]])(
    "takes %s to %s round Roberts Bank, not over it", (from, to) => {
      const track = trackBetween(from, to, 20.3, []);
      expect(track?.source).toBe("mesh");
      expect(inBox(track?.coordinates ?? [], [-123.295, 49.05, -123.24, 49.085])).toEqual([]);
    }
  );
});

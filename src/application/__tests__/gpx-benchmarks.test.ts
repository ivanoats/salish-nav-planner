// @vitest-environment node
import { readFileSync } from "node:fs";
import { assert, expect, it } from "vitest";
import { buildMeshGraph, type MeshFeatureCollection } from "@ivanoats/water-routing";
import { createComposition } from "@/composition-root";
import type { Location } from "@/domain/location";
import { buildGpxExport } from "../gpx-export";

const read = (name: string) => JSON.parse(readFileSync(`public/data/${name}.json`, "utf8"));
const collection: MeshFeatureCollection = read("salish-mesh");
const mesh = buildMeshGraph(collection);
const fixes: Location[] = read("location-fixes");
const locations = collection.features.flatMap(({ properties, geometry }): Location[] => {
  const { slug, region } = properties;
  if (geometry.type !== "Point" || typeof slug !== "string" || (region !== "US" && region !== "CA")) return [];
  const [lon, lat] = geometry.coordinates;
  return [fixes.find((fix) => fix.slug === slug) ?? { slug, region, name: slug, lon, lat }];
});
const places = new Map(locations.map((place) => [place.slug, place]));
const edge = (from: string, to: string, nm: number, via: string[] = []) =>
  ({ from, to, nm, via, hrMin: "1:00", routeUrl: "" });

const planner = createComposition({
  locations, edges: [
    edge("sidney", "bellingham", 42.7), edge("sidney", "orcas", 18.5, ["Poll Pass"]),
    edge("orcas", "blakely_island_marina", 5.3), edge("blakely_island_marina", "bellingham", 17.6),
    edge("matia", "orcas", 3.7), edge("matia", "bellingham", 16.9),
    edge("point_roberts", "active_pass", 13), edge("active_pass", "montague", 5.4),
  ], obstructions: read("obstructions"), passes: read("passes"), waypoints: read("waypoints"), windZones: [],
});

for (const reverse of [false, true]) {
  const trip = (a: string, b: string) => {
    const days = planner.planTrip({
      startSlug: reverse ? b : a, firstDestinationSlug: reverse ? a : b, endSlug: null,
      days: 1, mastHeightFeet: 50, draftFeet: 5, range: { minNm: 18, maxNm: 48 }, overrides: new Map(),
    }, mesh);
    const result = buildGpxExport(days, places, "ready");
    assert(result.status === "ready");
    const points = result.routes[0]!.points;
    const ordered = reverse ? points.toReversed() : points;
    return { points: ordered, nm: days[0]!.route!.totalNm };
  };

  it(`rejects the false 3.7 NM shortcut through Matia (reverse=${reverse})`, () => {
    const { points, nm } = trip("sidney", "bellingham");
    expect(nm).toBeCloseTo(41.4);
    expect(points[0]?.name).toBe("Sidney (offshore approach)");
    expect(points[0]?.coordinates).toEqual([-123.38816, 48.65171]);
    expect(points.filter((p) => p.name).map((p) => p.name)).toContain("blakely_island_marina");
  });

  it(`avoids the Bird Rock closure and Matia drying flats (reverse=${reverse})`, () => {
    const { points, nm } = trip("orcas", "matia");
    expect(nm).toBe(17.7);
    const line = points.map((p) => p.coordinates);
    expect(line).toContainEqual([-123.0181, 48.597]);
    expect(line).not.toContainEqual([-123.01674, 48.59709]);
    expect(line.at(-1)).toEqual([-122.84295, 48.751]);
    expect(points.at(-1)?.name).toBe("Matia Island (offshore approach)");
  });

  it(`labels both offshore limits of the Active Pass trip (reverse=${reverse})`, () => {
    const { points } = trip("point_roberts", "montague");
    expect(points[0]).toEqual({ name: "Point Roberts (offshore approach)", coordinates: [-123.06886, 48.97029] });
    expect(points.at(-1)).toEqual({
      name: "Montague Harbour, Galiano Island (offshore approach)", coordinates: [-123.39383, 48.8903],
    });
    expect(points.some((p) => p.name === "active_pass")).toBe(true);
  });
}

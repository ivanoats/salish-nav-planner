// @vitest-environment node
import { readFileSync } from "node:fs";
import { assert, expect, it } from "vitest";
import { Shoreline } from "../../../scripts/mesh/refine";
import { createComposition } from "@/composition-root";
import type { Location } from "@/domain/location";
import { buildMeshGraph, laneMiles, polylineLengthNm, type TrafficLanes } from "@ivanoats/water-routing";

const read = (name: string) => JSON.parse(readFileSync(`public/data/${name}.json`, "utf8"));
const mesh = buildMeshGraph(read("salish-mesh"));
const lanes: TrafficLanes = read("traffic-lanes");
const locations: Location[] = [
  { slug: "port_townsend", name: "Port Townsend", region: "US", lat: 48.10645, lon: -122.771 },
  { slug: "blakely_island_marina", name: "Blakely Island Marina", region: "US", lat: 48.58569, lon: -122.81462 },
  { slug: "friday", name: "Friday Harbor", region: "US", lat: 48.53963, lon: -123.01447 },
];

// The traced lines alone went 40.0 NM by way of the shipping lanes.
it.each([["port_townsend", "friday"], ["friday", "port_townsend"]])(
  "cuts across the strait from %s to %s", (from, to) => {
    const planner = createComposition({
      locations, edges: [{ from, to, nm: 30.2, via: [], hrMin: "6:00", routeUrl: "" }],
      obstructions: read("obstructions"), passes: read("passes"), waypoints: read("waypoints"), windZones: [],
    });
    const [day] = planner.planTrip({
      startSlug: from, firstDestinationSlug: to, endSlug: null, days: 1, mastHeightFeet: 50,
      range: { minNm: 0, maxNm: 100 }, overrides: new Map(),
    }, mesh);
    const track = day?.route?.legs[0]?.track;
    assert(track?.source === "mesh");
    expect(polylineLengthNm(track.coordinates.map(([lon, lat]) => ({ lon, lat })))).toBeLessThan(33);
    expect(laneMiles(track.coordinates, lanes).obliqueNm).toBe(0);
  });

// South shore of NOAA US5WA1HN 1/0, LNDARE 0226FA0A9DBBA1ED.
const breakwater = new Shoreline([[
  -122.8155561, 48.5860485, -122.8156768, 48.5860455, -122.815748, 48.5860475,
  -122.8158497, 48.5860101, -122.8159106, 48.586026, -122.8159147, 48.586027,
  -122.8160272, 48.5860548, -122.8161083, 48.5860821, -122.8161584, 48.5861129,
  -122.816213, 48.5861484, -122.81624, 48.5861859,
]]);

it.each([undefined, 6, 11].flatMap((draftFeet) => [
  { from: "port_townsend", to: "blakely_island_marina", draftFeet },
  { from: "blakely_island_marina", to: "port_townsend", draftFeet },
]))("clears the breakwater from $from to $to with draft $draftFeet",
  ({ from, to, draftFeet }) => {
    const planner = createComposition({
      locations, edges: [{ from, to, nm: 32.4, via: ["Thatcher Pass"], hrMin: "4:38", routeUrl: "" }],
      obstructions: read("obstructions"), passes: read("passes"), waypoints: read("waypoints"), windZones: [],
    });
    const [day] = planner.planTrip({
      startSlug: from, firstDestinationSlug: to, endSlug: null, days: 1, mastHeightFeet: 50, draftFeet,
      range: { minNm: 0, maxNm: 100 }, overrides: new Map(),
    }, mesh);
    const track = day?.route?.legs[0]?.track;
    assert(track?.source === "mesh");
    const port = [-122.81462, 48.58569] as const;
    expect(track.coordinates.at(from === "port_townsend" ? -1 : 0)).toEqual(port);
    expect(breakwater.crosses(port, [-122.81683, 48.58631])).toBe(true);
    const index = mesh.byKey.get(port.join());
    assert(index !== undefined);
    for (const { to } of mesh.nodes[index]!.edges) {
      const { lon, lat } = mesh.nodes[to]!.at;
      expect(breakwater.crosses(port, [lon, lat])).toBe(false);
    }
    expect(track.coordinates.slice(1).some((point, i) => breakwater.crosses(track.coordinates[i]!, point))).toBe(false);
  });

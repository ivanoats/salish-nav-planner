import { assert, describe, expect, it } from "vitest";
import {
  buildLaneNetwork,
  buildMeshGraph,
  crossesSquarely,
  crossLanesSquarely,
  findTrack,
  type LonLat,
  type MeshFeatureCollection,
  type Span,
  type TrackRequest,
  type TrafficLanes,
} from "../src/index.ts";

const network = (...lines: LonLat[][]): MeshFeatureCollection => ({
  features: lines.map((coordinates) => ({
    properties: {}, geometry: { type: "LineString", coordinates },
  })),
});

// Two ways from west to east round an island, at the equator so that a
// hundredth of a degree is 0.6 NM either way. A low bridge crosses the
// short southern way. The northern way is about 3.6 NM longer.
const south: LonLat[] = [[0, 0], [0.05, 0], [0.1, 0]];
const north: LonLat[] = [[0, 0], [0, 0.03], [0.1, 0.03], [0.1, 0]];
const water = buildMeshGraph(network(south, north));
const bridge: Span = { id: "bridge", lon: 0.05, lat: 0, clearanceFeet: 40, opens: false };
const ends = { from: { lon: 0, lat: 0 }, to: { lon: 0.1, lat: 0 } };

const lineOf = (request: TrackRequest, mesh = water) => {
  const result = findTrack(mesh, request);
  return result.status === "found" ? result.coordinates : result.status;
};

describe("findTrack without any published distance", () => {
  it("takes plain coordinates and gives the shortest line", () => {
    const result = findTrack(water, ends);
    assert(result.status === "found");
    expect(result.coordinates).toEqual(south);
    expect(result.nm).toBeCloseTo(6, 1);
    expect(result.spans).toEqual([]);
  });

  it("goes under a bridge that the boat fits, and lists it", () => {
    expect(findTrack(water, { ...ends, spans: [bridge], airDraftFeet: 40 }))
      .toMatchObject({ status: "found", coordinates: south, spans: [bridge] });
  });

  it("goes round a bridge that is too low, however much longer that is", () => {
    expect(lineOf({ ...ends, spans: [bridge], airDraftFeet: 41 })).toEqual(north);
  });

  it("goes under a low bridge that opens", () => {
    expect(lineOf({ ...ends, spans: [{ ...bridge, opens: true }], airDraftFeet: 60 })).toEqual(south);
  });

  it("counts a track as passing a span only within that span's own distance", () => {
    const beside = { ...bridge, lat: 0.002 };
    expect(lineOf({ ...ends, spans: [beside], airDraftFeet: 60 })).toEqual(north);
    expect(lineOf({ ...ends, spans: [{ ...beside, withinNm: 0.05 }], airDraftFeet: 60 })).toEqual(south);
  });

  it("does not let an adjacent span out of its own reach hide one the track passes", () => {
    const main = { ...bridge, lat: 0.003 };
    const side = { ...bridge, id: "side", lat: -0.002, adjacentTo: "bridge", withinNm: 0.05 };
    expect(findTrack(water, { ...ends, spans: [main, side] })).toMatchObject({ spans: [{ id: "bridge" }] });
    const near = { ...main, lat: -0.002, withinNm: 0.05 };
    const far = { ...side, lat: 0.003, withinNm: undefined };
    expect(findTrack(water, { ...ends, spans: [near, far] })).toMatchObject({ spans: [{ id: "side" }] });
  });

  it("does not hold a track-only span against a track that was not expected to pass it", () => {
    // The mileage fits the northern way, so an unexpected bridge would send the track there.
    const request = { ...ends, expectedNm: 9.6, expectedSpanIds: [], airDraftFeet: 40 };
    expect(lineOf({ ...request, spans: [bridge] })).toEqual(north);
    expect(findTrack(water, { ...request, spans: [{ ...bridge, trackOnly: true }] }))
      .toMatchObject({ coordinates: south, spans: [{ id: "bridge" }] });
  });

  it("names the low bridge in a passage even where another way is about as long", () => {
    const low = { ...ends, spans: [bridge], airDraftFeet: 60, passages: [[{ lon: 0.05, lat: 0 }]] };
    expect(findTrack(water, low)).toEqual({ status: "blocked", spans: [bridge], shallows: [] });
  });

  it("names the bridge where there is no way round", () => {
    const result = findTrack(buildMeshGraph(network(south)), { ...ends, spans: [bridge], airDraftFeet: 60 });
    expect(result).toEqual({ status: "blocked", spans: [bridge], shallows: [] });
  });

  it("goes through a passage it is asked to use", () => {
    expect(lineOf({ ...ends, passages: [[{ lon: 0.05, lat: 0.03 }]] })).toEqual(north);
  });

  it("never sends a tall boat under a bridge that the caller expected", () => {
    expect(lineOf({ ...ends, spans: [bridge], airDraftFeet: 60, expectedSpanIds: ["bridge"] })).toEqual(north);
  });

  it("finds nothing for a place off the network", () => {
    expect(findTrack(water, { ...ends, to: { lon: 5, lat: 5 } })).toEqual({ status: "none" });
  });

  it("moves an end to the nearest water unless it has to be exact", () => {
    const nearby = { lon: 0.01, lat: 0.001 };
    expect(lineOf({ ...ends, from: nearby })).toEqual(south);
    expect(lineOf({ ...ends, from: { ...nearby, exact: true } })).toBe("none");
  });

  it("asks the caller about each line", () => {
    expect(lineOf({ ...ends, accepts: (line) => line.length > 3, passages: [[{ lon: 0.05, lat: 0.03 }]] })).toEqual(north);
    expect(lineOf({ ...ends, accepts: () => false })).toBe("none");
  });
});

const directions = [
  { name: "eastbound", ...ends, reverse: false },
  { name: "westbound", from: ends.to, to: ends.from, reverse: true },
];

describe.each(directions)("$name constraints", ({ from, to, reverse }) => {
  const oriented = (line: LonLat[]) => reverse ? [...line].reverse() : line;
  const reviewed = {
    properties: { id: "south", reviewed: true },
    geometry: { type: "LineString" as const, coordinates: south },
  };

  it("checks the reviewed main bridge even when its neighbour is closer", () => {
    const main = { ...bridge, lat: 0.002 };
    const adjacent = { ...bridge, id: "other", adjacentTo: main.id, lat: 0.001, clearanceFeet: 80 };
    const mesh = buildMeshGraph({ features: [reviewed] });
    const trip = { from, to, spans: [main, adjacent], airDraftFeet: 40 };
    const crossing = { ...trip, reviewedSpanIds: [main.id] };
    expect(findTrack(mesh, trip)).toMatchObject({ status: "found", spans: [adjacent] });
    expect(findTrack(mesh, crossing)).toMatchObject({ status: "found", spans: [main] });
    expect(lineOf({ ...crossing, airDraftFeet: 41 }, mesh)).toBe("none");
  });

  it("requires the northern bridge even when the expected list is empty", () => {
    const over = { ...bridge, lat: 0.03 };
    const trip = { from, to, spans: [over], requiredSpanIds: [over.id] };
    expect(lineOf(trip)).toEqual(oriented(north));
    expect(lineOf({ ...trip, expectedSpanIds: [] })).toEqual(oriented(north));
  });

  it("rejects unknown required IDs even alongside a known bridge", () => {
    expect(lineOf({ from, to, requiredSpanIds: ["missing"] })).toBe("none");
    expect(lineOf({ from, to, spans: [bridge], requiredSpanIds: [bridge.id, "missing"] })).toBe("none");
  });

  it("matches exact endpoints at full precision without accepting a rounded neighbour", () => {
    const precise = { lon: 0.000001, lat: 0, exact: true };
    const line: LonLat[] = [[precise.lon, 0], [0.1, 0]];
    const trip = reverse ? { from, to: precise } : { from: precise, to };
    expect(lineOf(trip, buildMeshGraph(network(line)))).toEqual(oriented(line));
    expect(lineOf(trip)).toBe("none");
  });

  it("restricts reviewed lines to the US network for two US endpoints", () => {
    const features = [reviewed, {
      properties: { id: "north" }, geometry: { type: "LineString" as const, coordinates: north },
    }];
    const restricted = buildMeshGraph({ features, usLines: ["north"] });
    const trip = { from: { ...from, region: "US" }, to: { ...to, region: "US" },
      spans: [bridge], reviewedSpanIds: [bridge.id] };
    expect(lineOf(trip, restricted)).toBe("none");
    expect(lineOf({ ...trip, to }, restricted)).toEqual(oriented(south));
    expect(lineOf(trip, buildMeshGraph({ features, usLines: ["south"] }))).toEqual(oriented(south));
  });
});

it("takes the way out of a spur that is closer to the expected distance", () => {
  // The passage is up a spur. A track can leave it by the east (12 NM) or
  // reach it from the west (14.4 NM) without turning back.
  const tip: LonLat = [0.05, 0.04];
  const spur = buildMeshGraph(network(south, [[0.05, 0], tip],
    [tip, [0.05, 0.05], [0.1, 0.05], [0.1, 0]], [[0, 0], [0, 0.07], [0.05, 0.07], [0.05, 0.05]]));
  const trip = { ...ends, passages: [[{ lon: tip[0], lat: tip[1] }]] };
  const nmFor = (expectedNm?: number) => {
    const result = findTrack(spur, { ...trip, ...(expectedNm !== undefined && { expectedNm }) });
    assert(result.status === "found");
    return result.nm;
  };
  expect(nmFor()).toBeCloseTo(12, 1);
  expect(nmFor(12)).toBeCloseTo(12, 1);
  expect(nmFor(14.4)).toBeCloseTo(14.4, 1);
});

it("turns down a searched track far from the expected distance", () => {
  const round = { ...ends, spans: [bridge], airDraftFeet: 60 };
  expect(lineOf({ ...round, expectedNm: 9 })).toEqual(north);
  expect(findTrack(water, { ...round, expectedNm: 6 })).toEqual({ status: "blocked", spans: [bridge], shallows: [] });
});

it("allows only a reviewed line where a crossing needs one", () => {
  const request = { ...ends, spans: [bridge], reviewedSpanIds: ["bridge"] };
  expect(lineOf(request)).toBe("none");
  const reviewed = buildMeshGraph({
    features: [{ properties: { reviewed: true }, geometry: { type: "LineString", coordinates: south } }],
  });
  expect(lineOf(request, reviewed)).toEqual(south);
});

describe("crossLanesSquarely", () => {
  // One lane runs north between the ends. The traced line crosses it on a slant.
  const slant: LonLat[] = [[-0.05, 0], [0.05, 0.08]];
  const lanes: TrafficLanes = {
    areas: [{ flow: 0, ring: [[-0.01, -0.2], [0.01, -0.2], [0.01, 0.2], [-0.01, 0.2]] }],
    rails: [[[-0.012, -0.2], [-0.012, 0.2]], [[0.012, -0.2], [0.012, 0.2]]],
    crossings: [[[-0.012, 0.04], [0.012, 0.04]]],
  };
  const request = { from: { lon: -0.05, lat: 0 }, to: { lon: 0.05, lat: 0.08 } };
  const mesh = buildMeshGraph(network(slant));

  it("redraws a slanting line", () => {
    expect(crossesSquarely(slant, lanes)).toBe(false);
    const square = crossLanesSquarely(request, slant, buildLaneNetwork(mesh, lanes));
    assert(square !== null);
    expect(crossesSquarely(square.coordinates, lanes)).toBe(true);
    expect(square.coordinates[0]).toEqual(slant[0]);
    expect(square.coordinates.at(-1)).toEqual(slant[1]);
    expect(square.extraNm).toBeGreaterThan(0);
    expect(square.extraNm).toBeLessThan(1);
  });

  it.each(directions)("honours the caller's veto on a $name repair", ({ reverse }) => {
    const trip = reverse ? { from: request.to, to: request.from } : request;
    const line = reverse ? [...slant].reverse() : slant;
    const network = buildLaneNetwork(mesh, lanes);
    const accepts = (path: readonly LonLat[]) => !path.some(([lon, lat]) => lon === -0.012 && lat === 0.04);
    const constrained = { ...trip, accepts };
    expect(lineOf(constrained, mesh)).toEqual(line);
    expect(crossLanesSquarely(trip, line, network)).not.toBeNull();
    expect(crossLanesSquarely(constrained, line, network)).toBeNull();
  });

  it("gives nothing where the line needs no change or cannot have one", () => {
    const level: LonLat[] = [[-0.05, 0], [0.05, 0]];
    expect(crossLanesSquarely(request, level, buildLaneNetwork(mesh, lanes))).toBeNull();
    const stuck = buildLaneNetwork(mesh, { ...lanes, rails: [], crossings: [] });
    expect(crossLanesSquarely(request, slant, stuck)).toBeNull();
  });

  it("rejects a searched line that runs back along part of itself", () => {
    const stuck = buildLaneNetwork(mesh, { ...lanes, rails: [], crossings: [] });
    // No pair of steps has identical endpoints.
    const coordinates: LonLat[] = [[-0.05, 0], [-0.05, 0.01], [-0.05, 0.005]];
    expect(crossLanesSquarely(request, slant, stuck, () =>
      ({ status: "found", coordinates, spans: [], nm: 0.9, shallows: [] }))).toBeNull();
  });
});

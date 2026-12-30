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

  it("names the bridge where there is no way round", () => {
    const result = findTrack(buildMeshGraph(network(south)), { ...ends, spans: [bridge], airDraftFeet: 60 });
    expect(result).toEqual({ status: "blocked", spans: [bridge] });
  });

  it("goes through a passage it is asked to use", () => {
    expect(lineOf({ ...ends, passages: [[{ lon: 0.05, lat: 0.03 }]] })).toEqual(north);
  });

  it("never sends a tall boat under a bridge that the caller expected", () => {
    expect(lineOf({ ...ends, spans: [bridge], airDraftFeet: 60, expectedSpanIds: ["bridge"] })).toEqual(north);
  });

  it("goes under a bridge that is required", () => {
    const over = { ...bridge, lat: 0.03 };
    expect(lineOf({ ...ends, spans: [over], requiredSpanIds: ["bridge"] })).toEqual(north);
    expect(lineOf({ ...ends, spans: [over], requiredSpanIds: ["bridge"], expectedSpanIds: [] })).toEqual(north);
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

it("turns down a searched track far from the expected distance", () => {
  const round = { ...ends, spans: [bridge], airDraftFeet: 60 };
  expect(lineOf({ ...round, expectedNm: 9 })).toEqual(north);
  expect(findTrack(water, { ...round, expectedNm: 6 })).toEqual({ status: "blocked", spans: [bridge] });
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
      ({ status: "found", coordinates, spans: [], nm: 0.9 }))).toBeNull();
  });
});

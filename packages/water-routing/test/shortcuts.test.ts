import { assert, describe, expect, it } from "vitest";
import {
  buildLaneNetwork,
  buildMeshGraph,
  crossLanesSquarely,
  findTrack,
  type LonLat,
  type MeshFeatureCollection,
  type TrafficLanes,
} from "../src/index.ts";

const feature = (coordinates: LonLat[], properties = {}) =>
  ({ properties, geometry: { type: "LineString", coordinates } }) as const;
const network = (traced: LonLat[], shortcut: LonLat[]): MeshFeatureCollection =>
  ({ features: [feature(traced, { id: "traced" }), feature(shortcut, { id: "cut", shortcut: true })] });

// At the equator a hundredth of a degree is 0.6 NM.
const ends = { from: { lon: 0, lat: 0 }, to: { lon: 0.2, lat: 0 } };
const straight: LonLat[] = [[0, 0], [0.2, 0]];
const roundBy = (lat: number): LonLat[] => [[0, 0], [0.1, lat], [0.2, 0]];

const lineOn = (features: MeshFeatureCollection, request = {}) => {
  const result = findTrack(buildMeshGraph(features), { ...ends, ...request });
  return result.status === "found" ? result.coordinates : result.status;
};

describe("shortcuts", () => {
  it("are used where they save enough", () => {
    expect(lineOn(network(roundBy(0.05), straight))).toEqual(straight);
  });

  it("are left alone where they save little", () => {
    // About 0.24 NM longer than straight, in 12.
    expect(lineOn(network(roundBy(0.02), straight))).toEqual(roundBy(0.02));
  });

  it("are used where nothing else joins the ends", () => {
    expect(lineOn(network([[0, 0], [0.05, 0.05]], straight))).toEqual(straight);
  });

  it("give way to the other lines where only those go through the passage", () => {
    const passage = [{ lon: 0.1, lat: 0.05 }];
    expect(lineOn(network(roundBy(0.05), straight), { passages: [passage] })).toEqual(roundBy(0.05));
  });

  it("do not strand a trip that starts nearest to one, where only the other lines fit", () => {
    const cut: LonLat[] = [[-0.01, 0], [0.2, 0]];
    const passages = [[{ lon: 0.1, lat: 0.05 }]];
    const near = { lon: -0.01, lat: 0 };
    expect(lineOn(network(roundBy(0.05), cut), { from: near, passages })).toEqual(roundBy(0.05));
    expect(lineOn(network(roundBy(0.05), cut), { from: ends.to, to: near, passages }))
      .toEqual(roundBy(0.05).toReversed());
  });

  it("do not join the US network unless it lists them", () => {
    const us = { from: { ...ends.from, region: "US" as const }, to: { ...ends.to, region: "US" as const } };
    const features = network(roundBy(0.05), straight);
    expect(lineOn({ ...features, usLines: ["traced"] }, us)).toEqual(roundBy(0.05));
    expect(lineOn({ ...features, usLines: ["traced", "cut"] }, us)).toEqual(straight);
  });

  it("leave a network that has none as it was", () => {
    expect(buildMeshGraph({ features: [feature(straight)] }).withoutShortcuts).toBeUndefined();
  });
});

describe("crossLanesSquarely with shortcuts", () => {
  // One lane runs north between the ends. The traced line crosses it on a
  // slant, and a longer shortcut crosses it squarely further south.
  const slant: LonLat[] = [[-0.05, 0], [0.05, 0.08]];
  const level: LonLat[] = [[-0.05, 0], [0.05, 0], [0.05, 0.08]];
  const lanes: TrafficLanes = {
    areas: [{ flow: 0, ring: [[-0.01, -0.2], [0.01, -0.2], [0.01, 0.2], [-0.01, 0.2]] }],
    rails: [[[-0.012, -0.2], [-0.012, 0.2]], [[0.012, -0.2], [0.012, 0.2]]],
    crossings: [[[-0.012, 0.04], [0.012, 0.04]]],
  };
  const request = { from: { lon: -0.05, lat: 0 }, to: { lon: 0.05, lat: 0.08 } };
  const mesh = buildMeshGraph(network(slant, level));

  it("redraws a track that uses none without them", () => {
    const usual = findTrack(mesh, request);
    assert(usual.status === "found");
    expect(usual.coordinates).toEqual(slant);
    const square = crossLanesSquarely(request, slant, buildLaneNetwork(mesh, lanes));
    expect(square?.coordinates).toContainEqual([0.012, 0.04]);
  });

  it("uses them where that is the only square way", () => {
    const stuck = buildLaneNetwork(mesh, { ...lanes, rails: [], crossings: [] });
    expect(crossLanesSquarely(request, slant, stuck)?.coordinates).toEqual(level);
  });
});

describe.each([false, true])("shortcut endpoint and edge identity (reverse=%s)", (reverse) => {
  const orient = (line: LonLat[]) => reverse ? [...line].reverse() : line;
  const trip = (line: LonLat[]) => {
    const at = ([lon, lat]: LonLat) => ({ lon, lat, region: "US" });
    return { from: at(line[0]!), to: at(line.at(-1)!) };
  };

  it("keeps the nearest point even when only the shortcut reaches it", () => {
    const cut: LonLat[] = [[-0.018, 0], [0, 0], [0.2, 0]];
    const graph = buildMeshGraph({ ...network(straight, cut), usLines: ["traced", "cut"] });
    const line = orient(cut);
    const request = trip(line);
    for (const lat of [0, 0.001]) {
      const result = findTrack(graph, { ...request, from: { ...request.from, lat }, to: { ...request.to, lat } });
      expect(result).toMatchObject({ status: "found", coordinates: line });
    }
  });

  it("recognizes a shortcut between traced vertices when squaring a crossing", () => {
    const cut: LonLat[] = [[-0.05, 0], [0.05, 0.08]];
    const traced: LonLat[] = [cut[0]!, [-0.04, 0.15], [0.04, 0.15], cut[1]!];
    const graph = buildMeshGraph(network(traced, cut));
    const lanes: TrafficLanes = {
      areas: [{ flow: 0, ring: [[-0.01, -0.2], [0.01, -0.2], [0.01, 0.2], [-0.01, 0.2]] }],
      rails: [[[-0.012, -0.2], [-0.012, 0.2]], [[0.012, -0.2], [0.012, 0.2]]],
      crossings: [[[-0.012, 0.04], [0.012, 0.04]]],
    };
    const line = orient(cut);
    const request = trip(line);
    expect(findTrack(graph, request)).toMatchObject({ status: "found", coordinates: line });
    const square = crossLanesSquarely(request, line, buildLaneNetwork(graph, lanes));
    assert(square);
    expect(square.extraNm).toBeLessThan(1);
    expect(square.coordinates).toContainEqual([0.012, 0.04]);
  });
});

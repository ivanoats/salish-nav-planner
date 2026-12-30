import { assert, describe, expect, it } from "vitest";
import {
  buildMeshGraph,
  findTrack,
  graphForDepth,
  type DepthRun,
  type LonLat,
  type MeshFeatureCollection,
} from "../src/index.ts";

type Line = readonly [id: string, coordinates: LonLat[], depths?: Record<number, DepthRun[]>, shortcut?: boolean];
const network = (...lines: Line[]): MeshFeatureCollection => ({
  features: lines.map(([id, coordinates, segmentDepths, shortcut]) => ({
    properties: { id, segmentDepths, shortcut },
    geometry: { type: "LineString", coordinates },
  })),
});

// At the equator a hundredth of a degree is 0.6 NM. The bar is 1.2 NM from both ends.
const ends = { from: { lon: 0, lat: 0 }, to: { lon: 0.05, lat: 0 } };
const direct: LonLat[] = [[0, 0], [0.02, 0], [0.03, 0], [0.05, 0]];
const roundBy = (lat: number): LonLat[] => [[0, 0], [0.025, lat], [0.05, 0]];
const bar = (least: number, most: number | null, share = 1) => ({ 1: [[least, most, share]] as DepthRun[] });
const find = (features: MeshFeatureCollection, depthFeet?: number, request = {}) =>
  findTrack(buildMeshGraph(features), { ...ends, depthFeet, ...request });
const lineOf = (result: ReturnType<typeof find>) => {
  assert(result.status === "found");
  return result.coordinates;
};

describe("findTrack with a depth", () => {
  it("ignores depths without one", () => {
    const result = find(network(["direct", direct, bar(0, 3)]));
    expect(lineOf(result)).toEqual(direct);
    expect(result).toMatchObject({ shallows: [] });
  });

  it("takes deeper water close by, and only for the boat that needs it", () => {
    const features = network(["direct", direct, bar(6, 12)], ["deep", roundBy(0.01)]);
    expect(lineOf(find(features, 6))).toEqual(direct);
    expect(lineOf(find(features, 8))).toEqual(roundBy(0.01));
  });

  it("crosses water that may be deep enough, and says where", () => {
    const result = find(network(["direct", direct, bar(6, 12, 0.5)]), 8);
    assert(result.status === "found");
    const [shallow, ...rest] = result.shallows;
    expect(rest).toEqual([]);
    expect(shallow).toMatchObject({ leastFeet: 6, mostFeet: 12, lat: 0 });
    expect(shallow?.lon).toBeCloseTo(0.025);
    expect(shallow?.nm).toBeCloseTo(0.3, 1);
  });

  it("does not cross water that is too shallow throughout", () => {
    const features = network(["direct", direct, bar(3, 6)]);
    expect(find(features, 6).status).toBe("found");
    expect(find(features, 8)).toMatchObject({
      status: "blocked", spans: [], shallows: [{ leastFeet: 3, mostFeet: 6 }],
    });
  });

  it("counts a way round that is much longer than expected as no way", () => {
    const features = network(["direct", direct, bar(3, 6)], ["long", roundBy(0.1)]);
    expect(lineOf(find(features, 8))).toEqual(roundBy(0.1));
    expect(find(features, 8, { expectedNm: 3 }).status).toBe("blocked");
  });

  it("never blocks for a rock, which a boat can pass", () => {
    expect(find(network(["direct", direct, bar(0, null, 0.2)]), 8))
      .toMatchObject({ status: "found", shallows: [{ leastFeet: 0, mostFeet: null }] });
  });

  it("lets a boat out of a harbour that is too shallow", () => {
    const result = find(network(["direct", direct, { 0: [[0, 3, 0.1]] }]), 8);
    expect(result).toMatchObject({ status: "found", shallows: [{ leastFeet: 0, mostFeet: 3 }] });
  });

  it("reports shallows that follow each other as one, at the worst", () => {
    const depths = { 0: [[6, 12, 1]], 1: [[6, null, 1], [3, 12, 0.5]], 2: [[6, 12, 1]] } as Record<number, DepthRun[]>;
    const result = find(network(["direct", direct, depths]), 8);
    assert(result.status === "found");
    expect(result.shallows).toHaveLength(1);
    expect(result.shallows[0]).toMatchObject({ leastFeet: 3, mostFeet: 12 });
    expect(result.shallows[0]?.nm).toBeCloseTo(result.nm, 1);
  });

  it("applies to shortcuts and to the US network", () => {
    const features = network(["traced", roundBy(0.03)], ["cut", direct, bar(3, 6), true]);
    expect(lineOf(find(features, 3))).toEqual(direct);
    expect(lineOf(find(features, 8))).toEqual(roundBy(0.03));
    const us = { from: { ...ends.from, region: "US" as const }, to: { ...ends.to, region: "US" as const } };
    const american = { ...network(["shallow", direct, bar(3, 6)], ["foreign", roundBy(0.01)]), usLines: ["shallow"] };
    expect(find(american, 8).status).toBe("found");
    expect(find(american, 8, us).status).toBe("blocked");
  });
});

describe("graphForDepth", () => {
  it("makes one network for each depth", () => {
    const graph = buildMeshGraph(network(["direct", direct, bar(6, 12)]));
    expect(graphForDepth(graph, undefined)).toBe(graph);
    expect(graphForDepth(graph, 8)).toBe(graphForDepth(graph, 8));
    expect(graphForDepth(graph, 8)).not.toBe(graphForDepth(graph, 10));
  });
});

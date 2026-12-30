import { assert, describe, expect, it } from "vitest";
import {
  buildLaneNetwork,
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

  it("checks the open one of two lines that share a step", () => {
    const { features } = network(["shut", direct, bar(3, 6)], ["open", direct]);
    const [shut, open] = features;
    assert(shut && open);
    const costly = { ...open, properties: { ...open.properties, segmentPenalties: { 1: 9 } } };
    expect(find({ features: [shut, costly] }, 8)).toMatchObject({ status: "found", shallows: [] });
  });

  it("warns of the cheaper of two lines that share a step near an end", () => {
    const near: LonLat[] = [[0, 0], [0.005, 0]], rest: LonLat[] = [[0.005, 0], [0.05, 0]];
    const { features } = network(["shallow", near, { 0: [[3, 6, 1]] }], ["deep", near], ["rest", rest]);
    const [shallow, deep, onward] = features;
    assert(shallow && deep && onward);
    const costly = { ...deep, properties: { ...deep.properties, segmentPenalties: { 0: 9 } } };
    expect(find({ features: [shallow, costly, onward] }, 8))
      .toMatchObject({ status: "found", shallows: [{ leastFeet: 3, mostFeet: 6 }] });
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
    const result = find(network(["direct", direct, { 0: [[0, 3, 0.1, 0]] }]), 8);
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

describe.each([false, true])("depth limits in both directions (reverse=%s)", (reverse) => {
  const trip = reverse ? { from: ends.to, to: ends.from } : ends;
  const chord: LonLat[] = [[0, 0], [0.05, 0]];

  it("exempts only the shallow part inside the half-mile approach", () => {
    const test = (run: DepthRun) => find(network(["chord", chord, { 0: [run] }]), 8, trip);
    expect(test([3, 6, 1]).status).toBe("blocked");
    expect(test([3, 6, 0.1, 0.1]).status).toBe("blocked");
    expect(test([3, 6, 0.1, 0]).status).toBe("found");
    expect(test([3, 6, 0.1, 0.9]).status).toBe("found");
  });

  it("places the warning on the band and counts overlapping hazards once", () => {
    const result = find(network(["chord", chord, { 0: [[6, 12, 0.1, 0], [3, null, 0.02, 0.03]] }]), 8, trip);
    assert(result.status === "found");
    expect(result.shallows).toHaveLength(1);
    expect(result.shallows[0]?.lon).toBeCloseTo(0.002, 6);
    expect(result.shallows[0]?.nm).toBeCloseTo(0.3, 3);
  });

  it("blocks a reviewed crossing when a middle step is too shallow", () => {
    const features: MeshFeatureCollection = { features: [{
      properties: { reviewed: true, segmentDepths: bar(3, 6) },
      geometry: { type: "LineString", coordinates: direct },
    }] };
    const request = { ...trip, reviewedSpanIds: ["bridge"],
      spans: [{ id: "bridge", lon: 0.025, lat: 0, clearanceFeet: 80, opens: false }] };
    expect(find(features, 6, request).status).toBe("found");
    expect(find(features, 8, request)).toMatchObject({ status: "blocked", shallows: [{ mostFeet: 6 }] });
  });

  it("keeps an uncertain crossing if the deep alternative is too long", () => {
    const features = network(["direct", direct, bar(6, 12)], ["long", roundBy(0.035)]);
    const result = find(features, 8, { ...trip, expectedNm: 3 });
    expect(result).toMatchObject({ status: "found", shallows: [{ leastFeet: 6, mostFeet: 12 }] });
    expect(lineOf(result)).toEqual(reverse ? direct.toReversed() : direct);
  });

  it("leaves a rail whole where a crossing reaches it but no other", () => {
    const graph = buildMeshGraph(network(["line", chord]));
    const rail: LonLat[] = [[0.01, 0.01], [0.01, 0.05]];
    const { mesh } = buildLaneNetwork(graph, { areas: [], rails: [rail], crossings: [[[0.01, 0.02], [0.04, 0.02]]] });
    expect(mesh.byKey.has("0.01,0.02")).toBe(false);
  });

  it("clips depths at lane junctions and checks both rails and crossings", () => {
    const graph = buildMeshGraph(network(["line", chord, { 0: [[6, 12, 0.1, 0.05]] }]));
    const { mesh } = buildLaneNetwork(graph, {
      areas: [], rails: [[[0.01, -0.05], [0.01, 0.05]], [[0.04, -0.05], [0.04, 0.05]]],
      crossings: [[[0.01, 0.02], [0.04, 0.02]]],
      railDepths: { 0: { 0: [[5, 12, 0.1, 0.2]] } },
      crossingDepths: { 0: { 0: [[4, 12, 0.1, 0.25]] } },
    });
    const check = (a: LonLat, b: LonLat) => {
      const at = ([lon, lat]: LonLat) => ({ lon, lat, exact: true });
      const result = findTrack(mesh, { from: at(reverse ? b : a), to: at(reverse ? a : b), depthFeet: 8 });
      assert(result.status === "found");
      return result.shallows;
    };
    expect(check([0, 0], [0.01, 0])[0]?.lon).toBeCloseTo(0.005, 6);
    expect(check([0.01, 0], [0.04, 0])).toEqual([]);
    expect(check([0.01, -0.05], [0.01, 0])[0]?.lat).toBeCloseTo(-0.025, 6);
    expect(check([0.01, 0.02], [0.04, 0.02])[0]?.lon).toBeCloseTo(0.019, 6);
  });
});

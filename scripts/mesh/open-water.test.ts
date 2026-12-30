import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { buildMeshGraph, type MeshFeatureCollection } from "../../packages/water-routing/src/mesh.ts";
import type { TrafficLanes } from "../../packages/water-routing/src/lanes.ts";
import { combineDepths, joinLinks, openWaterLinks, readDepthFile, type DepthFile } from "./open-water.ts";
import type { LonLat } from "./types.ts";

const rows = (first: number, last: number, run: readonly [number, number]) =>
  Object.fromEntries(Array.from({ length: last - first + 1 }, (_, index) => [first + index, [run]]));
const depths = (open: DepthFile["open"], closed: DepthFile["open"] = {}): DepthFile =>
  ({ step: 0.001, minDepthMetres: 10, open, closed });
const nothing = depths({});
const noLanes: TrafficLanes = { areas: [], rails: [], crossings: [] };
const graphOf = (...lines: LonLat[][]) => buildMeshGraph({
  features: lines.map((coordinates) => ({ properties: {}, geometry: { type: "LineString", coordinates } })),
});

describe("combineDepths", () => {
  it("wants a clear cell on every side of the line", () => {
    const water = combineDepths(depths(rows(0, 10, [0, 50])), nothing);
    expect(water.isClear([0.005, 0.005], [0.045, 0.005])).toBe(true);
    expect(water.isClear([0.005, 0.001], [0.045, 0.001])).toBe(true);
    expect(water.isClear([0.005, 0], [0.045, 0])).toBe(false);
    expect(water.isClear([0.005, 0.005], [0.06, 0.005])).toBe(false);
  });

  it("lets a closed cell on the NOAA chart win over the Canadian depth", () => {
    const canada = depths(rows(0, 10, [0, 50]));
    const line = [[0.005, 0.005], [0.045, 0.005]] as const;
    expect(combineDepths(nothing, canada).isClear(...line)).toBe(true);
    expect(combineDepths(depths({}, { 5: [[25, 25]] }), canada).isClear(...line)).toBe(false);
  });
});

describe("openWaterLinks", () => {
  // Two harbour lines that meet only a long way south.
  const network = graphOf([[0.01, 0.01], [0.01, -0.1], [0.08, -0.1], [0.08, 0.01]]);
  const strait = depths(rows(0, 20, [0, 90]));

  it("joins two points across open water that the network goes round", () => {
    const links = openWaterLinks(network, combineDepths(strait, nothing), noLanes);
    expect(links).toEqual([[[0.01, 0.01], [0.08, 0.01]]]);
  });

  it("adds nothing across a shoal, or where the network is already direct", () => {
    const shoal = depths(Object.fromEntries(Object.keys(strait.open).map((y) => [y, [[0, 40], [44, 90]] as const])));
    expect(openWaterLinks(network, combineDepths(shoal, nothing), noLanes)).toEqual([]);
    const direct = graphOf([[0.01, 0.01], [0.08, 0.01]]);
    expect(openWaterLinks(direct, combineDepths(strait, nothing), noLanes)).toEqual([]);
  });

  it("does not run along a shipping lane, but may cross one squarely", () => {
    const lane = (flow: number): TrafficLanes => ({
      ...noLanes, areas: [{ flow, ring: [[0.03, -0.01], [0.06, -0.01], [0.06, 0.03], [0.03, 0.03], [0.03, -0.01]] }],
    });
    const water = combineDepths(strait, nothing);
    expect(openWaterLinks(network, water, lane(90))).toEqual([]);
    expect(openWaterLinks(network, water, lane(0))).toHaveLength(1);
  });
});

describe("joinLinks", () => {
  it("keeps every link once, in fewer lines", () => {
    const [a, b, c, d]: LonLat[] = [[0, 0], [1, 0], [2, 0], [1, 1]];
    const links = [[a, b], [c, b], [b, d]] as [LonLat, LonLat][];
    const lines = joinLinks(links);
    const segments = lines.flatMap((line) => line.slice(1).map((point, index) => [line[index], point].map(String).sort().join(" ")));
    expect(lines).toHaveLength(2);
    expect(segments.sort()).toEqual(links.map((link) => link.map(String).sort().join(" ")).sort());
  });
});

describe("the open water lines in the published mesh", () => {
  const { features }: MeshFeatureCollection = JSON.parse(readFileSync("public/data/salish-mesh.json", "utf8"));
  const lines = features.filter(({ properties }) => properties.kind === "open-water");

  it("never cross a cell that NOAA charts as shallow or obstructed", () => {
    const { closed = {}, step } = readDepthFile("scripts/mesh/us-open-water.json");
    const isClosed = (x: number, y: number) => closed[y]?.some(([first, last]) => x >= first && x <= last) ?? false;
    const hits = lines.flatMap(({ properties, geometry }) => {
      const line = geometry.coordinates as LonLat[];
      return line.slice(1).flatMap(([bx, by], index) => {
        const [ax, ay] = line[index] as LonLat;
        const steps = Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay)) / (step / 4));
        const isHit = Array.from({ length: steps + 1 }, (_, i) =>
          isClosed(Math.round((ax + ((bx - ax) * i) / steps) / step), Math.round((ay + ((by - ay) * i) / steps) / step))).some(Boolean);
        return isHit ? [properties.id] : [];
      });
    });
    expect(lines.length).toBeGreaterThan(1000);
    expect(hits).toEqual([]);
  });

  it("are all marked as shortcuts", () => {
    expect(lines.every(({ properties }) => properties.shortcut === true)).toBe(true);
  });
});

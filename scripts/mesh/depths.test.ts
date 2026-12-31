import { describe, expect, it } from "vitest";
import { deeperWays, stepKey } from "./deepen";
import { readDepths, segmentDepths, type DepthFile } from "./depths";
import type { LonLat } from "./types";

// Cells of 0.0001 degrees, about 11 m at the equator.
const STEP = 0.0001;
const DEEP = 0, HALF = 1, FLAT = 2;
const bands: DepthFile["bands"] = [[17, null], [6, 12], [0, 3]];
/** Water 60 cells high and 200 wide, with a band across the middle where `bandAt` says. */
const water = (
  bandAt: (y: number) => number | null,
  { dangers = [], closed = {} }: Partial<Pick<DepthFile, "dangers" | "closed">> = {}
) =>
  readDepths({
    step: STEP, bands, dangers, closed,
    rows: Object.fromEntries(Array.from({ length: 121 }, (_, index) => {
      const y = index - 60, band = bandAt(y);
      // A row whose middle is null has land there.
      return [y, band === null ? [0, 0, 90, DEEP, 20, 91, DEEP] : [0, 0, 90, DEEP, 0, 20, band, 0, 91, DEEP]];
    })),
  });
const straight: LonLat[] = [[0.001, 0], [0.019, 0]];

describe("readDepths", () => {
  it("unpacks the rows", () => {
    const { bandAt } = water((y) => (y === 0 ? null : HALF));
    expect([bandAt(-1, 0), bandAt(0, 0), bandAt(95, 0), bandAt(110, 0), bandAt(201, 0)]).toEqual([-1, DEEP, -1, DEEP, -1]);
    expect(bandAt(95, 1)).toBe(HALF);
    expect(bandAt(95, 99)).toBe(-1);
  });
});

describe("segmentDepths", () => {
  it("lists what lies under a segment, and nothing in deep water", () => {
    expect(segmentDepths(water(() => DEEP), straight)).toBeUndefined();
    const [run] = segmentDepths(water(() => HALF), straight)?.[0] ?? [];
    expect(run?.slice(0, 2)).toEqual([6, 12]);
    expect(run?.[2]).toBeCloseTo(20 / 180, 1);
  });

  it("counts from the start of the line", () => {
    expect(Object.keys(segmentDepths(water(() => FLAT), [[0.001, 0], [0.005, 0], ...straight.slice(1)]) ?? {})).toEqual(["1"]);
  });

  it.each([false, true])("retains a shallow stretch split into short edges (reverse=%s)", (reverse) => {
    const path: LonLat[] = Array.from({ length: 7 }, (_, i) => [(95 + i) * STEP, 0]);
    const runs = segmentDepths(water(() => FLAT), reverse ? path.reverse() : path);
    expect(Object.values(runs ?? {})).toEqual(Array(6).fill([[0, 3, 1, 0]]));
    expect(segmentDepths(water(() => FLAT), [[0.001, 0], [0.00901, 0]])?.[0]?.[0]?.[2]).toBeGreaterThan(0);
  });

  it("marks a rock as a least depth without a most", () => {
    expect(segmentDepths(water(() => DEEP, { dangers: [[50, 1, 4]] }), straight)?.[0]?.[0]?.slice(0, 2)).toEqual([4, null]);
    expect(segmentDepths(water(() => DEEP, { dangers: [[50, 4, 4]] }), straight)).toBeUndefined();
    // Deep enough for any boat the planner takes.
    expect(segmentDepths(water(() => DEEP, { dangers: [[50, 1, 17]] }), straight)).toBeUndefined();
  });
});

describe("deeperWays", () => {
  it("goes round a shoal by the deep water beside it", () => {
    const depths = water((y) => (y > 20 ? DEEP : FLAT));
    const [way, ...rest] = deeperWays(depths, straight);
    expect(rest).toEqual([]);
    expect(way?.[0]).toEqual(straight[0]);
    expect(way?.at(-1)).toEqual(straight[1]);
    expect(segmentDepths(depths, way ?? [])).toBeUndefined();
  });

  it("offers nothing where the line is deep or no way is better", () => {
    expect(deeperWays(water(() => DEEP), straight)).toEqual([]);
    expect(deeperWays(water(() => FLAT), straight)).toEqual([]);
  });

  it("keeps off a pier unless the line itself goes there", () => {
    const shoal = (y: number) => (y > 20 ? DEEP : FLAT);
    // One pier reaches from the shoal to the top of the chart. The other is at the berth.
    const pier = Object.fromEntries(Array.from({ length: 60 }, (_, y) => [y + 1, [100, 0, 1, 0]]));
    expect(deeperWays(water(shoal, { closed: pier }), straight)).toEqual([]);
    expect(deeperWays(water(shoal, { closed: { 0: [10, 0, 1, 0] } }), straight)).toHaveLength(1);
  });

  it("leaves a step alone that is drawn from the charts", () => {
    const shoal = water((y) => (y > 20 ? DEEP : FLAT));
    const line: LonLat[] = [[0.001, 0], [0.0095, 0], [0.0105, 0], [0.019, 0]];
    expect(deeperWays(shoal, line)).toHaveLength(1);
    const middle = stepKey([0.0105, 0], [0.0095, 0]);
    const ways = deeperWays(shoal, line, new Set([middle]));
    expect(ways.every((way) => way[0]?.[0] !== 0.001 || way.at(-1)?.[0] !== 0.019)).toBe(true);
  });

  it("does not cross land or uncharted water to get there", () => {
    expect(deeperWays(water((y) => (y > 20 ? DEEP : null)), straight)).toHaveLength(1);
    expect(deeperWays(water(() => null), straight)).toEqual([]);
    // Beyond the border the line has no charted depth, so a way there is unchecked.
    const across: LonLat[] = [[0.001, 0], [0.03, 0]];
    expect(deeperWays(water((y) => (y > 20 ? DEEP : FLAT)), across)).toEqual([]);
  });
});

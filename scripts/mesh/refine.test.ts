// @vitest-environment node
import { describe, expect, it } from "vitest";
import { refineLines, Shoreline } from "./refine";
import { makeShoals, segmentPenalties } from "./shoals";
import type { LonLat } from "./types";

const at = (east: number, north: number): LonLat => [
  -124 + east / (111_320 * Math.cos((49.5 * Math.PI) / 180)),
  49.5 + north / 111_320,
];
const way = (...points: [number, number][]) => points.flatMap(([x, y]) => at(x, y));

// Two islands 100 m deep, either side of a 60 m channel 400 m east of the line.
const channel = new Shoreline([
  way([-9000, -50], [370, -50], [370, 50], [-9000, 50], [-9000, -50]),
  way([430, -50], [9000, -50], [9000, 50], [430, 50], [430, -50]),
]);
const south = at(0, -1000);
const north = at(0, 1000);
const atSea = (point: LonLat) => Math.abs(point[1] - 49.5) > 0.004;
const clear = (shore: Shoreline, line: readonly LonLat[]) =>
  line.slice(1).every((point, i) => !shore.crosses(line[i] as LonLat, point));

describe("refineLines", () => {
  it("moves a line that crosses land into the real channel and keeps its ends", () => {
    const { lines, refined, unresolved } = refineLines(
      channel, [{ id: "a", line: [south, north], joins: true }], atSea
    );
    const line = lines.get("a") as LonLat[];
    expect(clear(channel, [south, north])).toBe(false);
    expect(clear(channel, line)).toBe(true);
    expect([line[0], line.at(-1)]).toEqual([south, north]);
    expect([refined, unresolved]).toEqual([1, []]);
  });

  it("leaves a line that stays in the water exactly as it was", () => {
    const line = [at(-2000, -1000), at(2000, -1000)];
    expect(refineLines(channel, [{ id: "a", line, joins: true }], atSea).lines.get("a")).toEqual(line);
  });

  it("leaves a line marked keep alone even where it crosses the shoreline", () => {
    const { lines, refined } = refineLines(
      channel, [{ id: "a", line: [south, north], joins: true, keep: true }], atSea
    );
    expect(lines.get("a")).toEqual([south, north]);
    expect(refined).toBe(0);
  });

  it("moves a junction drawn ashore to one place for every line that meets there", () => {
    const junction = at(200, 0);
    const { lines } = refineLines(channel, [
      { id: "a", line: [south, junction, north], joins: true },
      { id: "b", line: [junction, at(900, 1000)], joins: true },
    ], atSea);
    const [a, b] = [lines.get("a") as LonLat[], lines.get("b") as LonLat[]];
    expect(a).toContainEqual(b[0]);
    expect(clear(channel, a) && clear(channel, b)).toBe(true);
  });

  it("moves a line off US shallows into a channel narrower than the raster's cells", () => {
    // Shallow right across at 0 m north, but for a 60 m gap 400 m east of the line.
    const step = 0.0002;
    const cells: [number, number][] = [];
    for (let x = Math.round(at(-9000, 0)[0] / step); x <= Math.round(at(9000, 0)[0] / step); x++) {
      const gap = x * step > at(370, 0)[0] && x * step < at(430, 0)[0];
      if (!gap) for (let y = 247_498; y <= 247_502; y++) cells.push([x, y]);
    }
    const us = makeShoals(step, cells);
    const none = makeShoals(0.001, []);
    const open = new Shoreline([]);
    const shoals = { us, canada: none, raster: none };
    const input = [{ id: "a", line: [south, north], joins: true }];
    const { lines, refined, unresolved } = refineLines(open, input, atSea, shoals);
    const line = lines.get("a") as LonLat[];
    expect(segmentPenalties([us], [south, north])).toBeDefined();
    expect(segmentPenalties([us], line)).toBeUndefined();
    expect([line[0], line.at(-1)]).toEqual([south, north]);
    expect([refined, unresolved]).toEqual([1, []]);
    // The Canadian grid is too coarse to draw a channel, so it starts no search.
    const canada = { us: none, canada: us, raster: none };
    expect(refineLines(open, input, atSea, canada).lines.get("a")).toEqual([south, north]);
  });

  it("keeps the point where two lines meet beside a shoal", () => {
    const step = 0.0002;
    const shoal: [number, number][] = [];
    for (let x = Math.round(at(-150, 0)[0] / step); x <= Math.round(at(150, 0)[0] / step); x++) {
      for (let y = 247_498; y <= 247_502; y++) shoal.push([x, y]);
    }
    const none = makeShoals(0.001, []);
    const shoals = { us: makeShoals(step, shoal), canada: none, raster: none };
    const meeting = at(0, 300);
    const { lines, refined } = refineLines(new Shoreline([]), [
      { id: "a", line: [south, meeting, north], joins: true },
      { id: "b", line: [at(-900, 300), meeting, at(900, 300)], joins: false },
    ], atSea, shoals);
    const line = lines.get("a") as LonLat[];
    expect(refined).toBe(1);
    expect(line).toContainEqual(meeting);
    expect(segmentPenalties([shoals.us], line)).toBeUndefined();
  });

  it("reports a line it cannot get through instead of inventing a channel", () => {
    const wall = new Shoreline([way([-9000, -50], [9000, -50], [9000, 50], [-9000, 50], [-9000, -50])]);
    const { lines, unresolved } = refineLines(wall, [{ id: "a", line: [south, north], joins: true }], atSea);
    expect(unresolved).toEqual(["a"]);
    expect(lines.get("a")).toEqual([south, north]);
  });
});

// @vitest-environment node
import { describe, expect, it } from "vitest";
import { refineLines, Shoreline } from "./refine";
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

  it("reports a line it cannot get through instead of inventing a channel", () => {
    const wall = new Shoreline([way([-9000, -50], [9000, -50], [9000, 50], [-9000, 50], [-9000, -50])]);
    const { lines, unresolved } = refineLines(wall, [{ id: "a", line: [south, north], joins: true }], atSea);
    expect(unresolved).toEqual(["a"]);
    expect(lines.get("a")).toEqual([south, north]);
  });
});

// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { routeThroughWater, stringPullThroughWater, type Cell } from "./router";
import { buildShoals, coarsen, loadShoals, makeShoals, segmentPenalties, withShoals } from "./shoals";
import { measureClearance, type WaterGrid } from "./water-grid";

const COLS = 60;
const ROWS = 40;
/** Open water with 0.001 degree cells, centred like NONNA's on multiples of 0.001. */
const sea = (dry: (col: number, row: number) => boolean = () => false): WaterGrid => {
  const water = Uint8Array.from({ length: COLS * ROWS }, (_, i) => (dry(i % COLS, Math.floor(i / COLS)) ? 0 : 1));
  return {
    cols: COLS, rows: ROWS, minLon: 9.9995, minLat: 19.9995, dLon: 0.001, dLat: 0.001,
    water, clearance: measureClearance(water, COLS, ROWS),
    col: (lon) => Math.floor((lon - 9.9995) / 0.001), row: (lat) => Math.floor((lat - 19.9995) / 0.001),
    lon: (col) => 10 + col * 0.001, lat: (row) => 20 + row * 0.001,
  };
};
const block = (col0: number, col1: number, row0: number, row1: number) => {
  const cells: [number, number][] = [];
  for (let col = col0; col <= col1; col++) for (let row = row0; row <= row1; row++) cells.push([10_000 + col, 20_000 + row]);
  return makeShoals(0.001, cells);
};
const start = { col: 5, row: 20 };
const goal = { col: 55, row: 20 };
const trace = (grid: WaterGrid) => {
  const path = routeThroughWater(grid, start, goal) as Cell[];
  return { path, line: stringPullThroughWater(grid, path, 25) };
};
/** Shoal cells under a line, sampled finely. */
const crossed = (grid: WaterGrid, line: readonly Cell[]) => {
  const found = new Set<number>();
  line.slice(1).forEach((to, i) => {
    const from = line[i] as Cell;
    for (let step = 0; step <= 200; step++) {
      const col = Math.round(from.col + (step / 200) * (to.col - from.col));
      const row = Math.round(from.row + (step / 200) * (to.row - from.row));
      if (grid.shoal?.[row * grid.cols + col] === 1) found.add(row * grid.cols + col);
    }
  });
  return found.size;
};

describe("routing with shoals", () => {
  it("goes round a shoal that the straight line crosses, and stays off it when straightened", () => {
    const shoals = block(25, 35, 15, 24);
    const plain = trace(sea());
    const grid = withShoals(sea(), shoals);
    expect(crossed(grid, plain.line)).toBeGreaterThan(0);
    const { path, line } = trace(grid);
    expect(crossed(grid, path)).toBe(0);
    expect(crossed(grid, line)).toBe(0);
    expect([line[0], line.at(-1)]).toEqual([start, goal]);
  });

  it("still crosses a bar when there is no deeper way", () => {
    const grid = withShoals(sea(), block(30, 31, 0, ROWS - 1));
    expect(crossed(grid, trace(grid).path)).toBeGreaterThan(0);
  });

  it("never crosses land to avoid a shoal", () => {
    // A wall with one gap, and the gap is shallow.
    const grid = withShoals(sea((col, row) => col === 30 && (row < 18 || row > 22)), block(29, 31, 18, 22));
    const { path, line } = trace(grid);
    expect(path.every(({ col, row }) => grid.water[row * COLS + col] === 1)).toBe(true);
    expect(line.length).toBeGreaterThanOrEqual(2);
  });

  it("treats water without a depth as passable, and leaves the grid alone without depths", () => {
    expect(trace(withShoals(sea(), makeShoals(0.001, []))).path).toEqual(trace(sea()).path);
    const grid = sea();
    expect(withShoals(grid, null)).toBe(grid);
  });
});

it("marks every finer cell a shoal touches", () => {
  const coarse = sea();
  const fine = { ...coarse, dLon: 0.0005, dLat: 0.0005, col: (lon: number) => Math.floor((lon - 9.9995) / 0.0005),
    row: (lat: number) => Math.floor((lat - 19.9995) / 0.0005) };
  const marked = withShoals(fine, block(5, 5, 5, 5)).shoal as Uint8Array;
  expect(marked[10 * COLS + 10]).toBe(1);
  expect(marked[11 * COLS + 11]).toBe(1);
  expect(marked[14 * COLS + 14]).toBe(0);
});

it("widens cells where most of the wide cell is shallow, west of Greenwich too", () => {
  const cells: [number, number][] = [];
  for (let x = -612_502; x <= -612_498; x++) for (let y = 240_000; y <= 240_002; y++) cells.push([x, y]);
  const full = coarsen(makeShoals(0.0002, cells), 5);
  expect(full.step).toBeCloseTo(0.001);
  expect(full.cells).toEqual(makeShoals(0.001, [[-122_500, 48_000]]).cells);
  expect(coarsen(makeShoals(0.0002, cells.slice(0, 10)), 5).cells.size).toBe(0);
});

it("says when there is no depth file", () => {
  expect(loadShoals("/nonexistent/shoals.json")).toBeNull();
});

it("does not simplify a clear path across even a short shoal corner", () => {
  const shoal = new Uint8Array(COLS * ROWS);
  shoal[20 * COLS + 18] = 1;
  const grid = { ...sea(), shoal };
  const a = { col: 10, row: 10 }, b = { col: 23, row: 28 };
  for (const [from, to] of [[a, b], [b, a]] as const) {
    const path = routeThroughWater(grid, from, to) as Cell[];
    expect(crossed(grid, [from, to])).toBe(1);
    expect(crossed(grid, path)).toBe(0);
    expect(crossed(grid, stringPullThroughWater(grid, path, 3))).toBe(0);
  }
});

it("prices only the shallow fraction in either direction, including clipped cells", () => {
  const shoals = makeShoals(1, [[18, 20]]);
  const penalties = segmentPenalties([shoals], [[10, 10], [23, 28], [10, 10], [10, 14]]);
  expect(penalties?.[0]).toBeGreaterThan(0);
  expect(penalties?.[1]).toEqual(penalties?.[0]);
  expect(penalties?.[2]).toBeUndefined();
  expect(segmentPenalties([shoals], [[18, 19], [18, 21]])).toEqual({ 0: 2.5 });
  expect(segmentPenalties([shoals], [[17, 20], [18, 21]])).toBeUndefined();
});

it("requires shoals by default and skips even an existing file on explicit opt-out", () => {
  const dir = mkdtempSync(join(tmpdir(), "mesh-shoals-"));
  const path = join(dir, "shoals.json");
  const paths = { canada: path, us: join(dir, "us.json") };
  writeFileSync(paths.us, JSON.stringify({ step: 0.001, rows: { 7: [[1, 3], [9, 9]] } }));
  try {
    expect(() => buildShoals(paths, false)).toThrow("MESH_WITHOUT_DEPTHS");
    expect(buildShoals(paths, true)).toBeNull();
    writeFileSync(path, JSON.stringify({ step: 0.001, cells: [[1, 2]] }));
    expect(buildShoals(paths, false)?.raster.cells.size).toBe(5);
    expect(buildShoals(paths, true)).toBeNull();
    writeFileSync(path, JSON.stringify({ step: 0, cells: [] }));
    expect(() => buildShoals(paths, false)).toThrow("Invalid shoal grid spacing");
    expect(buildShoals(paths, true)).toBeNull();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

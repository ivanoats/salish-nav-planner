/**
 * Water too shallow to route through where there is a way round.
 *
 * The cells come from CHS NONNA-100 by way of `nonna-shoals.py`, and stay
 * in a directory Git ignores. No cell means deep enough *or* unknown.
 */
import { existsSync, readFileSync } from "node:fs";
import type { WaterGrid } from "./water-grid";

export interface Shoals {
  readonly step: number;
  readonly cells: ReadonlySet<number>;
}

const keyOf = (x: number, y: number) => x * 1_000_000 + y;

export const makeShoals = (step: number, cells: Iterable<readonly [number, number]>): Shoals => {
  const keys = new Set<number>();
  for (const [x, y] of cells) keys.add(keyOf(x, y));
  return { step, cells: keys };
};

export const loadShoals = (path: string): Shoals | null => {
  if (!existsSync(path)) return null;
  const file = JSON.parse(readFileSync(path, "utf8")) as { step: number; cells: [number, number][] };
  return makeShoals(file.step, file.cells);
};

/** The grid with every cell that touches a shoal marked. */
export const withShoals = (grid: WaterGrid, shoals: Shoals | null): WaterGrid => {
  if (shoals === null) return grid;
  const { cols, rows, minLon, minLat, dLon, dLat } = grid;
  const shoal = new Uint8Array(cols * rows);
  const { step, cells } = shoals;
  const lastX = Math.ceil((minLon + cols * dLon) / step);
  const lastY = Math.ceil((minLat + rows * dLat) / step);
  for (let x = Math.floor(minLon / step); x <= lastX; x++) {
    const col0 = Math.max(0, grid.col((x - 0.5) * step));
    const col1 = Math.min(cols - 1, grid.col((x + 0.5) * step));
    for (let y = Math.floor(minLat / step); y <= lastY; y++) {
      if (!cells.has(keyOf(x, y))) continue;
      const row1 = Math.min(rows - 1, grid.row((y + 0.5) * step));
      for (let row = Math.max(0, grid.row((y - 0.5) * step)); row <= row1; row++) {
        for (let col = col0; col <= col1; col++) shoal[row * cols + col] = 1;
      }
    }
  }
  return { ...grid, shoal };
};

/**
 * Water too shallow to route through where there is a way round.
 *
 * Canadian cells come from CHS NONNA-100 by way of `nonna-shoals.py`, and stay
 * in a directory Git ignores. US cells come from NOAA charts by way of
 * `enc-shoals.py`. No cell means deep enough *or* unknown.
 */
import { existsSync, readFileSync } from "node:fs";
import type { LonLat } from "./types";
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
  if (!Number.isFinite(file.step) || file.step <= 0) throw new Error("Invalid shoal grid spacing");
  return makeShoals(file.step, file.cells);
};

/** `enc-shoals.py` stores runs of cells, [first x, last x], by y. */
export const loadRuns = (path: string): Shoals => {
  const { step, rows } = JSON.parse(readFileSync(path, "utf8")) as {
    step: number; rows: Record<string, [number, number][]>;
  };
  const cells: [number, number][] = [];
  for (const [y, runs] of Object.entries(rows)) {
    for (const [first, last] of runs) for (let x = first; x <= last; x++) cells.push([x, Number(y)]);
  }
  return makeShoals(step, cells);
};

/** The same shoals on cells `factor` times as wide. A cell counts when most of it is shallow. */
export const coarsen = ({ step, cells }: Shoals, factor: number): Shoals => {
  const counts = new Map<number, number>();
  for (const key of cells) {
    const y = ((key % 1_000_000) + 1_000_000) % 1_000_000;
    const x = (key - y) / 1_000_000;
    const wide = keyOf(Math.round(x / factor), Math.round(y / factor));
    counts.set(wide, (counts.get(wide) ?? 0) + 1);
  }
  const most = [...counts].filter(([, count]) => count * 2 > factor * factor);
  return { step: step * factor, cells: new Set(most.map(([key]) => key)) };
};

/** The grid with every cell that touches a shoal marked, on top of any already marked. */
export const withShoals = (grid: WaterGrid, shoals: Shoals | null): WaterGrid => {
  if (shoals === null) return grid;
  const { cols, rows, minLon, minLat, dLon, dLat } = grid;
  const shoal = grid.shoal?.slice() ?? new Uint8Array(cols * rows);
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

export interface ShoalLayers {
  /** Both countries on 0.001 degree cells, for the 80 m raster. */
  readonly raster: Shoals;
  readonly canada: Shoals;
  /** On finer cells, which leave a narrow channel open beside its banks. */
  readonly us: Shoals;
}

/** An explicit opt-out must also bypass a stale or malformed local file. */
export function buildShoals(paths: { canada: string; us: string }, withoutDepths: boolean): ShoalLayers | null {
  if (withoutDepths) return null;
  const canada = loadShoals(paths.canada);
  if (canada === null) {
    throw new Error(
      `${paths.canada} is missing. See docs/adr/0010-canadian-depth-screen.md to make it, or set ` +
        "MESH_WITHOUT_DEPTHS=1 to build a mesh that ignores depths."
    );
  }
  const us = loadRuns(paths.us);
  const factor = Math.round(canada.step / us.step);
  if (factor % 2 !== 1 || Math.abs(us.step * factor - canada.step) > 1e-9) {
    throw new Error("US shoal cells must divide the Canadian ones an odd number of times");
  }
  const wide = coarsen(us, factor);
  return { canada, us, raster: { step: canada.step, cells: new Set([...canada.cells, ...wide.cells]) } };
}

/**
 * Visits each cell a segment crosses, with the fraction of the segment inside
 * it. Integer coordinates are cell centres. Split at every half-integer
 * boundary, including short corner clips. A vertex touch alone has zero length.
 */
export function walkCells(
  x: number, y: number, endX: number, endY: number,
  visit: (col: number, row: number, fraction: number) => void
): void {
  const dx = endX - x, dy = endY - y;
  const sx = Math.sign(dx), sy = Math.sign(dy);
  let col = Math.floor(x + 0.5), row = Math.floor(y + 0.5);
  let t = 0;
  while (t < 1) {
    const tx = dx === 0 ? Infinity : (col + sx / 2 - x) / dx;
    const ty = dy === 0 ? Infinity : (row + sy / 2 - y) / dy;
    const next = Math.min(tx, ty, 1);
    visit(col, row, next - t);
    if (tx <= ty) col += sx;
    if (ty <= tx) row += sy;
    t = next;
  }
}

/** Fraction of a segment inside marked cells. */
export function markedFraction(
  x: number, y: number, endX: number, endY: number,
  marked: (col: number, row: number) => boolean
): number {
  let fraction = 0;
  walkCells(x, y, endX, endY, (col, row, share) => {
    if (marked(col, row)) fraction += share;
  });
  return fraction;
}

export const SHOAL_PENALTY = 5;

/** Fraction of the straight leg between two points that is over a shoal. */
export const shoalFraction = ({ step, cells }: Shoals, a: LonLat, b: LonLat): number =>
  markedFraction(a[0] / step, a[1] / step, b[0] / step, b[1] / step, (x, y) => cells.has(keyOf(x, y)));

/** Is this point over a shoal? */
export const isShoal = ({ step, cells }: Shoals, [lon, lat]: LonLat): boolean =>
  cells.has(keyOf(Math.round(lon / step), Math.round(lat / step)));

/** Extra routing cost per segment of the final, rounded polyline. No soundings. */
export function segmentPenalties(layers: readonly Shoals[], line: readonly LonLat[]) {
  const penalties: Record<number, number> = {};
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1] as LonLat, b = line[i] as LonLat;
    const fraction = Math.min(1, layers.reduce((total, shoals) => total + shoalFraction(shoals, a, b), 0));
    if (fraction > 0) penalties[i - 1] = Math.ceil(fraction * SHOAL_PENALTY * 10000) / 10000;
  }
  return Object.keys(penalties).length ? penalties : undefined;
}

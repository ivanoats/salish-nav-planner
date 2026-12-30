/**
 * Charted depths of the lines in US water, from NOAA charts by way of
 * `enc-depths.py`. A cell that is not listed is land or has no charted depth.
 */
import { readFileSync } from "node:fs";
import type { DepthRun } from "@ivanoats/water-routing";
import { walkCells } from "./shoals";
import type { LonLat } from "./types";

type Band = readonly [least: number, most: number | null];

export interface Depths {
  readonly step: number;
  readonly bands: readonly Band[];
  /** Index into `bands`, or -1 off the chart. */
  bandAt(x: number, y: number): number;
  /** Least feet over a rock, wreck or obstruction, for the cells around it. */
  readonly dangers: ReadonlyMap<number, number>;
  /** Whether a structure stands on a cell, or entry to it is prohibited. */
  isClosed(x: number, y: number): boolean;
}

/** What `enc-depths.py` writes. A row is its first x, then [gap, length, band] for each run. */
export interface DepthFile {
  readonly step: number;
  readonly bands: readonly Band[];
  readonly dangers: readonly (readonly [x: number, y: number, feet: number])[];
  readonly rows: PackedRows;
  /** Cells with a structure or closed to entry, packed like `rows`. */
  readonly closed: PackedRows;
}

type PackedRows = Readonly<Record<string, readonly number[]>>;

/** At least this deep is enough for any boat the planner takes. */
export const DEEP_FEET = 17;
/** Cells marked each way around a danger, about 40 m, as `enc-shoals.py` does. */
const DANGER_REACH = 2;

export const cellKey = (x: number, y: number) => x * 1_000_000 + y;

/** Unpacks rows into a lookup that gives -1 for a cell that is not in them. */
const unpack = (rows: PackedRows): ((x: number, y: number) => number) => {
  // Millions of cells, so keep each row as one byte per cell.
  const cells = new Map<number, { west: number; codes: Uint8Array }>();
  for (const [y, row] of Object.entries(rows)) {
    const west = row[0] as number;
    const runs: [number, number, number][] = [];
    let x = 0;
    for (let at = 1; at + 2 < row.length; at += 3) {
      const [gap, length, band] = row.slice(at, at + 3) as [number, number, number];
      runs.push([x + gap, x + gap + length, band]);
      x += gap + length;
    }
    const codes = new Uint8Array(x);
    for (const [first, end, band] of runs) codes.fill(band + 1, first, end);
    cells.set(Number(y), { west, codes });
  }
  return (x, y) => {
    const row = cells.get(y);
    return (row?.codes[x - row.west] ?? 0) - 1;
  };
};

export const readDepths = ({ step, bands, dangers, rows, closed }: DepthFile): Depths => {
  const closedAt = unpack(closed);
  const near = new Map<number, number>();
  for (const [x, y, feet] of dangers) {
    for (let dx = -DANGER_REACH; dx <= DANGER_REACH; dx++) {
      for (let dy = -DANGER_REACH; dy <= DANGER_REACH; dy++) {
        const key = cellKey(x + dx, y + dy);
        near.set(key, Math.min(feet, near.get(key) ?? Infinity));
      }
    }
  }
  return { step, bands, bandAt: unpack(rows), dangers: near, isClosed: (x, y) => closedAt(x, y) >= 0 };
};

export const loadDepths = (path: string): Depths =>
  readDepths(JSON.parse(readFileSync(path, "utf8")) as DepthFile);

/** The depth bands each segment of a line crosses, by segment index. */
export const segmentDepths = (
  { step, bands, bandAt, dangers }: Depths, line: readonly LonLat[]
): Record<number, DepthRun[]> | undefined => {
  const found: Record<number, DepthRun[]> = {};
  for (let at = 0; at + 1 < line.length; at++) {
    const [a, b] = [line[at] as LonLat, line[at + 1] as LonLat];
    // A continuous shoal can span many short edges. Keep every encounter
    // and merge only adjacent cells of the same band within this segment.
    const runs: DepthRun[] = [];
    const lastIndex = new Map<string, number>();
    let position = 0;
    const add = ([least, most]: Band, share: number) => {
      const id = [least, most].join();
      const index = lastIndex.get(id);
      const last = index === undefined ? undefined : runs[index];
      if (index !== undefined && last && last[3] !== undefined && Math.abs(last[3] + last[2] - position) < 1e-9) {
        runs[index] = [least, most, last[2] + share, last[3]];
      } else {
        lastIndex.set(id, runs.length);
        runs.push([least, most, share, position]);
      }
    };
    walkCells(a[0] / step, a[1] / step, b[0] / step, b[1] / step, (x, y, share) => {
      if (share <= 0) return;
      const band = bands[bandAt(x, y)];
      if (band && band[0] < DEEP_FEET) add(band, share);
      const danger = dangers.get(cellKey(x, y));
      if (danger !== undefined && danger < DEEP_FEET) add([danger, null], share);
      position += share;
    });
    // One millionth of a segment is under 2 cm on a 10 NM link.
    const round = (value: number) => Math.round(value * 1e6) / 1e6;
    const packed = runs.flatMap(([least, most, share, start = 0]): DepthRun[] =>
      round(share) > 0 ? [[least, most, round(share), round(start)]] : []);
    if (packed.length) found[at] = packed;
  }
  return Object.keys(found).length > 0 ? found : undefined;
};

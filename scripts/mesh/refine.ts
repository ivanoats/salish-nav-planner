/**
 * Re-traces the stretches the 80 m raster draws over land or US shallows.
 *
 * An entrance narrower than a cell survives in the raster as a straight
 * cut through its banks, and the raster's own land check cannot object.
 * Here every line is tested against the shoreline itself, and a stretch
 * that crosses it is searched again on a 10 m grid of the same coastline.
 * Where that finds no way through, the line is left as it was and the
 * build reports it. A stretch over US shallows is searched again the same way,
 * since a marked channel is often narrower than the raster's cells too.
 */
import { routeThroughWater, snapToWater, stringPullThroughWater } from "./router";
import { isShoal, shoalFraction, withShoals, type ShoalLayers } from "./shoals";
import type { LonLat } from "./types";
import { drawLine, measureClearance, type WaterGrid } from "./water-grid";

const FINE_METRES = 10;
const METRES_PER_DEGREE = 111_320;
/** Room around a stretch for the real channel to be somewhere else. */
const MARGIN_METRES = 2_000;
/** Give up on stretches that would need a larger grid than this. */
const MAX_CELLS = 12_000_000;
/** How far a harbour or junction may be from water on the fine grid. */
const SNAP_CELLS = 100;
/** Shallows shorter than this along a segment are not worth a new search. */
const SHOAL_METRES = 15;
/** Size of an index bucket, in degrees. */
const BUCKET = 0.005;

const keyOf = (point: LonLat) => `${point[0]},${point[1]}`;
const metresPerLon = (lat: number) => METRES_PER_DEGREE * Math.cos((lat * Math.PI) / 180);
export const metresBetween = (a: LonLat, b: LonLat) =>
  Math.hypot((b[0] - a[0]) * metresPerLon((a[1] + b[1]) / 2), (b[1] - a[1]) * METRES_PER_DEGREE);

/** Coastline segments, indexed so that a short line can be tested quickly. */
export class Shoreline {
  private readonly buckets = new Map<string, number[]>();
  private readonly flat: number[] = [];

  constructor(ways: readonly (readonly number[])[]) {
    for (const way of ways) {
      for (let i = 0; i + 3 < way.length; i += 2) {
        const [x0, y0, x1, y1] = way.slice(i, i + 4) as [number, number, number, number];
        const at = this.flat.length;
        this.flat.push(x0, y0, x1, y1);
        for (const key of Shoreline.keys(x0, y0, x1, y1)) {
          const bucket = this.buckets.get(key);
          if (bucket === undefined) this.buckets.set(key, [at]);
          else bucket.push(at);
        }
      }
    }
  }

  private static *keys(x0: number, y0: number, x1: number, y1: number) {
    const right = Math.floor(Math.max(x0, x1) / BUCKET);
    const top = Math.floor(Math.max(y0, y1) / BUCKET);
    for (let x = Math.floor(Math.min(x0, x1) / BUCKET); x <= right; x++) {
      for (let y = Math.floor(Math.min(y0, y1) / BUCKET); y <= top; y++) yield `${x},${y}`;
    }
  }

  /** Does the straight leg between two points touch the shoreline? */
  crosses(from: LonLat, to: LonLat): boolean {
    const pieces = Math.max(
      1,
      Math.ceil(Math.max(Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1])) / BUCKET)
    );
    const point = (step: number): LonLat => [
      from[0] + (step / pieces) * (to[0] - from[0]),
      from[1] + (step / pieces) * (to[1] - from[1]),
    ];
    for (let step = 0; step < pieces; step++) {
      const a = point(step);
      const b = point(step + 1);
      for (const key of Shoreline.keys(a[0], a[1], b[0], b[1])) {
        for (const at of this.buckets.get(key) ?? []) {
          const [x0, y0, x1, y1] = this.flat.slice(at, at + 4) as [number, number, number, number];
          const side = (p: LonLat, q: LonLat, x: number, y: number) =>
            Math.sign((q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]));
          if (
            side(a, b, x0, y0) !== side(a, b, x1, y1) &&
            side([x0, y0], [x1, y1], a[0], a[1]) !== side([x0, y0], [x1, y1], b[0], b[1])
          ) {
            return true;
          }
        }
      }
    }
    return false;
  }

  /** Every segment in the buckets a box touches, as flat x0,y0,x1,y1. */
  *within(minLon: number, minLat: number, maxLon: number, maxLat: number) {
    const seen = new Set<number>();
    for (const key of Shoreline.keys(minLon, minLat, maxLon, maxLat)) {
      for (const at of this.buckets.get(key) ?? []) {
        if (seen.has(at)) continue;
        seen.add(at);
        yield this.flat.slice(at, at + 4) as [number, number, number, number];
      }
    }
  }
}

/** Cells joined to `start` without crossing a blocked one, or null if it is blocked itself. */
const flood = (blocked: Uint8Array, cols: number, start: number): Uint8Array | null => {
  if (blocked[start] === 1) return null;
  const water = new Uint8Array(blocked.length);
  const stack = [start];
  water[start] = 1;
  while (stack.length > 0) {
    const index = stack.pop() as number;
    const x = index % cols;
    for (const next of [
      x > 0 ? index - 1 : -1,
      x + 1 < cols ? index + 1 : -1,
      index - cols,
      index + cols < water.length ? index + cols : -1,
    ]) {
      if (next < 0 || water[next] === 1 || blocked[next] === 1) continue;
      water[next] = 1;
      stack.push(next);
    }
  }
  return water;
};

/** The water connected to `sea` around some points, at 10 m, or null if that is too large. */
export const fineGrid = (
  shoreline: Shoreline,
  points: readonly LonLat[],
  sea: LonLat,
  shoals: ShoalLayers | null = null
): WaterGrid | null => {
  const lats = points.map((point) => point[1]);
  const lons = points.map((point) => point[0]);
  const perLon = metresPerLon((Math.min(...lats) + Math.max(...lats)) / 2);
  const dLat = FINE_METRES / METRES_PER_DEGREE;
  const dLon = FINE_METRES / perLon;
  const minLat = Math.min(...lats) - MARGIN_METRES / METRES_PER_DEGREE;
  const minLon = Math.min(...lons) - MARGIN_METRES / perLon;
  const maxLat = Math.max(...lats) + MARGIN_METRES / METRES_PER_DEGREE;
  const maxLon = Math.max(...lons) + MARGIN_METRES / perLon;
  const cols = Math.ceil((maxLon - minLon) / dLon);
  const rows = Math.ceil((maxLat - minLat) / dLat);
  if (cols * rows > MAX_CELLS) return null;

  const col = (lon: number) => Math.floor((lon - minLon) / dLon);
  const row = (lat: number) => Math.floor((lat - minLat) / dLat);
  const blocked = new Uint8Array(cols * rows);
  for (const [x0, y0, x1, y1] of shoreline.within(minLon, minLat, maxLon, maxLat)) {
    drawLine(blocked, cols, rows, col(x0), row(y0), col(x1), row(y1));
  }

  const water = flood(blocked, cols, row(sea[1]) * cols + col(sea[0]));
  if (water === null) return null;
  const grid: WaterGrid = {
    cols,
    rows,
    minLon,
    minLat,
    dLon,
    dLat,
    water,
    clearance: measureClearance(water, cols, rows),
    col,
    row,
    lon: (c) => minLon + (c + 0.5) * dLon,
    lat: (r) => minLat + (r + 0.5) * dLat,
  };
  return shoals === null ? grid : withShoals(withShoals(grid, shoals.canada), shoals.us);
};

export interface RefineLine {
  readonly id: string;
  readonly line: readonly LonLat[];
  /** Ends that are published positions, which may be ashore. */
  readonly harbourStart?: boolean;
  readonly harbourEnd?: boolean;
  /** Lines whose vertices join the network, so must move together. */
  readonly joins: boolean;
  /** Leave the line's own course alone; only follow junctions that move. */
  readonly keep?: boolean;
}

export interface RefineResult {
  readonly lines: ReadonlyMap<string, LonLat[]>;
  /** Stretches traced again. */
  readonly refined: number;
  /** Lines with a stretch that still crosses the shoreline. Shallows with no way round are not listed. */
  readonly unresolved: readonly string[];
}

/**
 * `atSea` must be true only for positions certain to be open water, since
 * each search floods outward from one.
 */
export const refineLines = (
  shoreline: Shoreline,
  lines: readonly RefineLine[],
  atSea: (point: LonLat) => boolean,
  shoals: ShoalLayers | null = null
): RefineResult => {
  // A vertex used by two network lines is a junction and has to survive.
  const uses = new Map<string, number>();
  for (const { line, joins } of lines) {
    if (!joins) continue;
    for (const key of new Set(line.map(keyOf))) uses.set(key, (uses.get(key) ?? 0) + 1);
  }
  const isJunction = (point: LonLat) => (uses.get(keyOf(point)) ?? 0) > 1;

  // Lines also meet at raster vertices they happen to share, and a route may
  // change from one to the other there. Moving off a shoal must not part them.
  const sharing = new Map<string, number>();
  for (const { line } of lines) {
    for (const key of new Set(line.map(keyOf))) sharing.set(key, (sharing.get(key) ?? 0) + 1);
  }
  const isMeeting = (point: LonLat) =>
    (sharing.get(keyOf(point)) ?? 0) > 1 && !(shoals !== null && isShoal(shoals.us, point));
  const crossesShore = (span: readonly LonLat[]) =>
    span.slice(1).some((point, i) => shoreline.crosses(span[i] as LonLat, point));

  const shallow = (a: LonLat, b: LonLat) =>
    shoals !== null && shoalFraction(shoals.us, a, b) * metresBetween(a, b) > SHOAL_METRES;
  const settled = (point: LonLat) => atSea(point) && !(shoals !== null && isShoal(shoals.us, point));

  /** Stretches between two points in deep water (or line ends) that cross the shore or a shoal. */
  const stretches = (line: readonly LonLat[]) => {
    const found: [number, number][] = [];
    for (let i = 0; i + 1 < line.length; i++) {
      const a = line[i] as LonLat, b = line[i + 1] as LonLat;
      if (!shoreline.crosses(a, b) && !shallow(a, b)) continue;
      let from = i;
      let to = i + 1;
      while (from > 0 && !settled(line[from] as LonLat)) from--;
      while (to + 1 < line.length && !settled(line[to] as LonLat)) to++;
      const last = found.at(-1);
      if (last !== undefined && from <= last[1]) last[1] = Math.max(last[1], to);
      else found.push([from, to]);
    }
    return found;
  };

  const work = lines.map((item) => ({ item, found: item.keep === true ? [] : stretches(item.line) }));

  // Settle the junctions first, so that every line meets at the same place.
  const moved = new Map<string, LonLat>();
  for (const { item, found } of work) {
    for (const [from, to] of found) {
      const span = item.line.slice(from, to + 1);
      const sea = span.find(atSea);
      if (sea === undefined) continue;
      let grid: WaterGrid | null | undefined;
      for (const point of span) {
        if (!isJunction(point) || atSea(point) || moved.has(keyOf(point))) continue;
        grid ??= fineGrid(shoreline, span, sea, shoals);
        if (grid === null) break;
        const cell = snapToWater(grid, point[0], point[1], { maxCells: SNAP_CELLS, wantClearance: 2 });
        if (cell !== null) moved.set(keyOf(point), [grid.lon(cell.col), grid.lat(cell.row)]);
      }
    }
  }
  const settle = (point: LonLat): LonLat => moved.get(keyOf(point)) ?? point;

  /**
   * The points a new line must still pass: the ends, the junctions, and other
   * meeting points if the stretch is ashore nowhere. The rest came from the raster.
   */
  const stopsOf = (span: readonly LonLat[]) => {
    const ashore = crossesShore(span);
    return span.filter((point, i) =>
      i === 0 || i === span.length - 1 || isJunction(point) || (!ashore && isMeeting(point)));
  };

  const searched = new Map<string, LonLat[] | null>();
  const retrace = (span: readonly LonLat[], startAshore: boolean, endAshore: boolean) => {
    const sea = span.find(atSea);
    if (sea === undefined) return null;
    const grid = fineGrid(shoreline, span, sea, shoals);
    if (grid === null) return null;
    const stops = stopsOf(span);
    const out: LonLat[] = [];
    for (let i = 0; i + 1 < stops.length; i++) {
      const ends = [stops[i], stops[i + 1]].map((stop) => {
        const [lon, lat] = settle(stop as LonLat);
        return snapToWater(grid, lon, lat, { maxCells: SNAP_CELLS, wantClearance: 1 });
      });
      const [start, goal] = ends;
      if (!start || !goal) return null;
      const path = routeThroughWater(grid, start, goal, { margin: Math.max(grid.cols, grid.rows) });
      if (path === null) return null;
      const leg = stringPullThroughWater(grid, path, 3).map(
        (cell): LonLat => [grid.lon(cell.col), grid.lat(cell.row)]
      );
      // Meet each stop exactly. A harbour ashore keeps a last short hop.
      if (i > 0 || !startAshore) leg[0] = settle(stops[i] as LonLat);
      else leg.unshift(stops[i] as LonLat);
      if (i + 2 < stops.length || !endAshore) leg[leg.length - 1] = settle(stops[i + 1] as LonLat);
      else leg.push(stops[i + 1] as LonLat);
      out.push(...(i === 0 ? leg : leg.slice(1)));
    }
    return out;
  };

  const result = new Map<string, LonLat[]>();
  const unresolved: string[] = [];
  let refined = 0;
  for (const { item, found } of work) {
    const out: LonLat[] = [];
    let at = 0;
    for (const [from, to] of found) {
      out.push(...item.line.slice(at, from).map(settle));
      const span = item.line.slice(from, to + 1);
      const startAshore = from === 0 && item.harbourStart === true;
      const endAshore = to === item.line.length - 1 && item.harbourEnd === true;
      const key = `${startAshore}|${endAshore}|${item.joins}|${span.map(keyOf).join("|")}`;
      let leg = searched.get(key);
      if (leg === undefined) {
        leg = retrace(span, startAshore, endAshore);
        searched.set(key, leg);
      }
      if (leg !== null) refined++;
      else if (crossesShore(span)) unresolved.push(item.id);
      out.push(...(leg ?? span.map(settle)));
      at = to + 1;
    }
    out.push(...item.line.slice(at).map(settle));
    result.set(
      item.id,
      out.filter((point, i) => i === 0 || keyOf(point) !== keyOf(out[i - 1] as LonLat))
    );
  }
  return { lines: result, refined, unresolved: [...new Set(unresolved)] };
};

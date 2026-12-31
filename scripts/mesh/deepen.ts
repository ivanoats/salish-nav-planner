/**
 * Deeper ways past the shallow stretches of a line, for boats that draw more.
 *
 * The network was traced to keep off water under 6 ft. This searches the
 * charted depths for a way past each stretch that is shallower than most keels
 * need. The way goes beside the line instead of replacing it, so a shallow
 * boat keeps the shorter one.
 */
import { cellKey, DEEP_FEET, type Depths } from "./depths";
import { metresBetween } from "./refine";
import { walkCells } from "./shoals";
import type { LonLat } from "./types";

/** Look for a deeper way past water that may be shallower than this. */
const LOOK_BELOW_FEET = 12;
/** Shallow stretches this close together are passed as one. */
const JOIN_METRES = 400;
/** How far to each side to look, in metres. */
const REACH_METRES = 1000;
/** Keep a way only if it costs this share of the line it passes, or less. */
const WORTH_KEEPING = 0.8;

/** What a metre costs over land, a structure, a closed area or water without a charted depth. */
const LAND = 200;
const DANGER = 15;
/** Most metres of a way that may be uncharted. Beyond the border the way was not checked. */
const MAX_UNCHARTED = 15;
/** What a metre costs by charted depth. Deep water is 1. */
const costOfBand = ([least, most]: readonly [number, number | null]): number => {
  if (least >= DEEP_FEET) return 1;
  if (least >= LOOK_BELOW_FEET) return 1.5;
  if (least >= 8) return 2.5;
  if (least >= 6) return 4;
  if (most === null || most > 6) return 12;
  return most > 0 ? 20 : 60;
};

type XY = readonly [x: number, y: number];

const round = (value: number) => Math.round(value * 1e5) / 1e5;

/** Names a step of a line, whichever way it runs. */
export const stepKey = (a: LonLat, b: LonLat): string => [a.join(), b.join()].sort((p, q) => p.localeCompare(q)).join("|");

/** `fixed` holds the steps that must stay as they are, by `stepKey`. */
export const deeperWays = (
  depths: Depths, line: readonly LonLat[], fixed: ReadonlySet<string> = new Set()
): LonLat[][] => {
  const { step, bands, bandAt, dangers, isClosed } = depths;
  const bandCosts = bands.map(costOfBand);
  const costAt = (x: number, y: number) => {
    if (isClosed(x, y)) return LAND;
    const danger = dangers.get(cellKey(x, y));
    return (bandCosts[bandAt(x, y)] ?? LAND) + (danger !== undefined && danger < LOOK_BELOW_FEET ? DANGER : 0);
  };
  const gridOf = ([lon, lat]: LonLat): XY => [lon / step, lat / step];
  const costBetween = (a: LonLat, b: LonLat) => {
    const [from, to] = [gridOf(a), gridOf(b)];
    let cost = 0;
    walkCells(from[0], from[1], to[0], to[1], (x, y, share) => { cost += share * costAt(x, y); });
    return cost * metresBetween(a, b);
  };
  const costOf = (path: readonly LonLat[]) =>
    path.slice(1).reduce((sum, point, index) => sum + costBetween(path[index] as LonLat, point), 0);
  const isShallow = (a: LonLat, b: LonLat) => {
    const [from, to] = [gridOf(a), gridOf(b)];
    let shallow = false;
    walkCells(from[0], from[1], to[0], to[1], (x, y, share) => {
      if (share > 0 && costAt(x, y) > 2) shallow = true;
    });
    return shallow;
  };

  /** Stretches of the line, as vertex indices, with a shallow segment at each end. */
  const stretches: [number, number][] = [];
  let lastFixed = -1;
  for (let at = 0; at + 1 < line.length; at++) {
    const [from, to] = [line[at] as LonLat, line[at + 1] as LonLat];
    if (fixed.has(stepKey(from, to))) lastFixed = at;
    else if (isShallow(from, to)) {
      const last = stretches.at(-1);
      const gap = last && line.slice(last[1], at).reduce((sum, point, index) =>
        sum + metresBetween(point, line[last[1] + index + 1] as LonLat), 0);
      if (last && gap !== undefined && gap < JOIN_METRES && lastFixed < last[1]) last[1] = at + 1;
      else stretches.push([at, at + 1]);
    }
  }

  return stretches.flatMap(([start, end]) => {
    const old = line.slice(start, end + 1);
    const path = cheapestPath(old[0] as LonLat, old.at(-1) as LonLat, old, step, costAt);
    if (path === null) return [];
    const straight = straighten(path, costBetween);
    return costOf(straight) <= costOf(old) * WORTH_KEEPING && isClear(depths, straight, old)
      ? [straight]
      : [];
  });
};

/**
 * Whether a way keeps to charted water, off structures and out of closed areas.
 * It may share the closed cells of the line it passes, such as a berth.
 */
const isClear = ({ step, bandAt, isClosed }: Depths, way: readonly LonLat[], old: readonly LonLat[]): boolean => {
  const shared = new Set<number>();
  walkLine(old, step, (x, y) => { shared.add(cellKey(x, y)); });
  let uncharted = 0, clear = true;
  walkLine(way, step, (x, y, metres) => {
    if (bandAt(x, y) < 0) uncharted += metres;
    if (metres > 0 && isClosed(x, y) && !shared.has(cellKey(x, y))) clear = false;
  });
  return clear && uncharted <= MAX_UNCHARTED;
};

const walkLine = (
  line: readonly LonLat[], step: number, visit: (x: number, y: number, metres: number) => void
): void => line.slice(1).forEach((to, index) => {
  const from = line[index] as LonLat;
  const metres = metresBetween(from, to);
  walkCells(from[0] / step, from[1] / step, to[0] / step, to[1] / step, (x, y, share) => visit(x, y, share * metres));
});

/** Drops points while the straight line across them costs no more. */
const straighten = (path: readonly LonLat[], costBetween: (a: LonLat, b: LonLat) => number): LonLat[] => {
  const kept: LonLat[] = [path[0] as LonLat];
  let anchor = 0, along = 0;
  for (let at = 1; at < path.length; at++) {
    along += costBetween(path[at - 1] as LonLat, path[at] as LonLat);
    const next = path[at + 1];
    if (next === undefined) break;
    const onward = along + costBetween(path[at] as LonLat, next);
    if (costBetween(path[anchor] as LonLat, next) <= onward) continue;
    kept.push(path[at] as LonLat);
    anchor = at;
    along = 0;
  }
  return [...kept, path.at(-1) as LonLat];
};

const cheapestPath = (
  from: LonLat, to: LonLat, around: readonly LonLat[], step: number,
  costAt: (x: number, y: number) => number
): LonLat[] | null => {
  const metresY = step * 60 * 1852;
  const metresX = metresY * Math.cos((from[1] * Math.PI) / 180);
  const xs = around.map(([lon]) => lon / step), ys = around.map(([, lat]) => lat / step);
  const west = Math.floor(Math.min(...xs) - REACH_METRES / metresX);
  const south = Math.floor(Math.min(...ys) - REACH_METRES / metresY);
  const cols = Math.ceil(Math.max(...xs) + REACH_METRES / metresX) - west + 1;
  const rows = Math.ceil(Math.max(...ys) + REACH_METRES / metresY) - south + 1;
  const indexOf = ([lon, lat]: LonLat) =>
    (Math.round(lat / step) - south) * cols + Math.round(lon / step) - west;
  const [start, goal] = [indexOf(from), indexOf(to)];
  if (start === goal) return null;

  const costs = new Float32Array(cols * rows);
  for (let at = 0; at < costs.length; at++) costs[at] = costAt(west + (at % cols), south + Math.floor(at / cols));
  const best = new Float64Array(cols * rows).fill(Infinity);
  const cameFrom = new Int32Array(cols * rows).fill(-1);
  const steps = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].flatMap((dx) =>
    dx === 0 && dy === 0 ? [] : [{ dx, dy, metres: Math.hypot(dx * metresX, dy * metresY) }]));
  const queue = new Queue();
  best[start] = 0;
  queue.push(0, start);
  for (let at = queue.pop(); at !== undefined && at !== goal; at = queue.pop()) {
    const [col, row, reached] = [at % cols, Math.floor(at / cols), best[at] as number];
    for (const { dx, dy, metres } of steps) {
      if (col + dx < 0 || col + dx >= cols || row + dy < 0 || row + dy >= rows) continue;
      const next = at + dy * cols + dx;
      const cost = reached + metres * ((costs[at] as number) + (costs[next] as number)) / 2;
      if (cost >= (best[next] as number)) continue;
      best[next] = cost;
      cameFrom[next] = at;
      queue.push(cost, next);
    }
  }
  if (cameFrom[goal] === -1) return null;
  const path: LonLat[] = [];
  for (let at = cameFrom[goal] as number; at !== start; at = cameFrom[at] as number) {
    path.push([round((west + (at % cols)) * step), round((south + Math.floor(at / cols)) * step)]);
  }
  return [from, ...path.reverse(), to];
};

/** A binary heap of cells by cost. A cell pushed twice is popped twice, which is harmless. */
class Queue {
  private readonly costs: number[] = [];
  private readonly cells: number[] = [];

  push(cost: number, cell: number) {
    let at = this.costs.length;
    while (at > 0) {
      const parent = (at - 1) >> 1;
      if ((this.costs[parent] as number) <= cost) break;
      this.set(at, this.costs[parent] as number, this.cells[parent] as number);
      at = parent;
    }
    this.set(at, cost, cell);
  }

  pop(): number | undefined {
    const top = this.cells[0];
    const cost = this.costs.pop(), cell = this.cells.pop();
    if (cost === undefined || cell === undefined || this.costs.length === 0) return top;
    let at = 0;
    for (let child = 1; child < this.costs.length; child = 2 * at + 1) {
      if (child + 1 < this.costs.length && (this.costs[child + 1] as number) < (this.costs[child] as number)) child++;
      if ((this.costs[child] as number) >= cost) break;
      this.set(at, this.costs[child] as number, this.cells[child] as number);
      at = child;
    }
    this.set(at, cost, cell);
    return top;
  }

  private set(at: number, cost: number, cell: number) {
    this.costs[at] = cost;
    this.cells[at] = cell;
  }
}

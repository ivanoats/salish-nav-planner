import { haversineNm } from "./geo.ts";
import type { DepthStep } from "./mesh.ts";
import type { Coordinates, LonLat } from "./types.ts";

/**
 * Part of a line over water that a chart gives one depth band, in feet at
 * chart datum. `most` is null where the chart does not say how deep it gets,
 * as in a dredged channel or beside a rock. The optional start is a fraction
 * along the directed segment. Older networks provide only the share.
 */
export type DepthRun = readonly [least: number, most: number | null, share: number, start?: number];

/** Reverse the positions as well as the order when traversing an edge backwards. */
export const reversedDepths = (runs: readonly DepthRun[]): DepthRun[] =>
  runs.toReversed().map(([least, most, share, start]) =>
    start === undefined ? [least, most, share] : [least, most, share, Math.max(0, 1 - start - share)]);

/** Intersect each band with one part of a segment split by lane junctions. */
export const clippedDepths = (runs: readonly DepthRun[], a: number, b: number): DepthRun[] =>
  runs.flatMap((run): DepthRun[] => {
    const [least, most, share, start] = run;
    if (start === undefined) return [run];
    const left = Math.max(a, start), right = Math.min(b, start + share);
    return right > left ? [[least, most, (right - left) / (b - a), (left - a) / (b - a)]] : [];
  });

/** Overlapping hazards and depth bands count only once towards distance. */
function* exposures(depths: readonly DepthRun[], depthFeet: number) {
  let covered = 0;
  const short = depths.filter(([least]) => least < depthFeet);
  // Legacy shares have no position. Report them once at the edge midpoint.
  let legacy: DepthRun | undefined;
  for (const run of short) {
    if (run[3] !== undefined) continue;
    covered = Math.min(1, covered + run[2]);
    legacy = legacy ? shallower(legacy, run) : run;
  }
  if (legacy) yield { run: legacy, added: covered };
  for (const run of short.filter((band) => band[3] !== undefined).sort((a, b) => (a[3] ?? 0) - (b[3] ?? 0))) {
    const [, , share, offset] = run;
    const start = offset ?? covered;
    const end = Math.min(1, start + share);
    const added = Math.max(0, end - Math.max(covered, start));
    covered = Math.max(covered, end);
    yield { run, added };
  }
}

export const shallowShare = (depths: readonly DepthRun[] | undefined, depthFeet: number): number => {
  if (!depths) return 0;
  let share = 0;
  for (const { added } of exposures(depths, depthFeet)) share += added;
  return share;
};

const between = (from: Coordinates, to: Coordinates, fraction: number): Coordinates => ({
  lon: from.lon + (to.lon - from.lon) * fraction,
  lat: from.lat + (to.lat - from.lat) * fraction,
});

/** Only the shallow portion inside an approach is exempt. For an unlocated
 * band the whole edge must fit. */
const APPROACH_NM = 0.5;
export const fitsDepth = (
  from: Coordinates, to: Coordinates, runs: readonly DepthRun[], depthFeet: number, ends: readonly Coordinates[]
) => runs.every(([, most, share, start]) => {
  if (most === null || most >= depthFeet) return true;
  const a = start === undefined ? from : between(from, to, start);
  const b = start === undefined ? to : between(from, to, Math.min(1, start + share));
  if (ends.some((end) => haversineNm(end, a) <= APPROACH_NM && haversineNm(end, b) <= APPROACH_NM)) return true;
  // On a short trip the approach from each end can cover the entire run.
  const reach = (point: Coordinates) => APPROACH_NM - Math.min(...ends.map((end) => haversineNm(end, point)));
  return reach(a) + reach(b) >= haversineNm(a, b);
});

/** Whether even the deepest water in some charted band is not enough. */
export const isTooShallow = (depths: readonly DepthRun[] | undefined, depthFeet: number): boolean =>
  (depths ?? []).some(([, most]) => most !== null && most < depthFeet);

/** Shallow water on a track. */
export interface Shallow extends Coordinates {
  /** Least depth charted on it, in feet at chart datum. */
  readonly leastFeet: number;
  /** Most depth charted in the shallowest band, or null where the chart gives none. */
  readonly mostFeet: number | null;
  /** How much of the track is shallow. */
  readonly nm: number;
}

/** Shallow stretches this close together are reported as one. */
const JOIN_WITHIN_NM = 0.5;

const pointAt = ([lon, lat]: LonLat): Coordinates => ({ lon, lat });

/** Recheck the entire candidate, including reviewed lines and lane repairs
 * whose local search endpoints are not the actual harbour approaches. */
export const fitsTrack = (steps: readonly DepthStep[], line: readonly LonLat[], depthFeet: number) => {
  const ends = [pointAt(line[0]!), pointAt(line.at(-1)!)];
  return steps.every(({ from, to, depths }) => fitsDepth(pointAt(from), pointAt(to), depths, depthFeet, ends));
};

/** How deep a band can be. An unknown depth counts as deeper than any other. */
const rankOf = ([least, most]: DepthRun): readonly [number, number] => [least, most ?? Infinity];
const shallower = (a: DepthRun, b: DepthRun): DepthRun => {
  const [[leastA, mostA], [leastB, mostB]] = [rankOf(a), rankOf(b)];
  return leastA < leastB || (leastA === leastB && mostA <= mostB) ? a : b;
};

/** Report the middle of the shallowest encounter, not the middle of its edge. */
export const shallowsFor = (steps: readonly DepthStep[], depthFeet: number): Shallow[] => {
  const found: { worst: DepthRun; shallow: Shallow; end: Coordinates }[] = [];
  for (const { from, to, depths } of steps) {
    const a = pointAt(from), b = pointAt(to);
    const length = haversineNm(a, b);
    for (const { run, added } of exposures(depths, depthFeet)) {
      const [leastFeet, mostFeet, share, offset] = run;
      const start = offset === undefined ? a : between(a, b, offset);
      const end = offset === undefined ? b : between(a, b, Math.min(1, offset + share));
      const marker = between(start, end, 0.5);
      const last = found.at(-1);
      const nm = length * added;
      if (!last || haversineNm(last.end, start) > JOIN_WITHIN_NM) {
        found.push({ worst: run, end, shallow: { ...marker, leastFeet, mostFeet, nm } });
        continue;
      }
      last.worst = shallower(last.worst, run);
      const position = last.worst === run ? { ...marker, leastFeet, mostFeet } : last.shallow;
      last.shallow = { ...position, nm: last.shallow.nm + nm };
      last.end = end;
    }
  }
  return found.map(({ shallow }) => shallow);
};

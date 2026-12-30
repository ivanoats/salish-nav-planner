import { haversineNm } from "./geo.ts";
import type { DepthStep } from "./mesh.ts";
import type { Coordinates, LonLat } from "./types.ts";

/**
 * Part of a line over water that a chart gives one depth band, in feet at
 * chart datum. `most` is null where the chart does not say how deep it gets,
 * as in a dredged channel or beside a rock.
 */
export type DepthRun = readonly [least: number, most: number | null, share: number];

/** The share of a line where the chart does not promise enough water. */
export const shallowShare = (depths: readonly DepthRun[] | undefined, depthFeet: number): number =>
  Math.min(1, (depths ?? []).reduce((sum, [least, , share]) => (least < depthFeet ? sum + share : sum), 0));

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

/** How deep a band can be. An unknown depth counts as deeper than any other. */
const rankOf = ([least, most]: DepthRun): readonly [number, number] => [least, most ?? Infinity];
const shallower = (a: DepthRun, b: DepthRun): DepthRun => {
  const [[leastA, mostA], [leastB, mostB]] = [rankOf(a), rankOf(b)];
  return leastA < leastB || (leastA === leastB && mostA <= mostB) ? a : b;
};

/**
 * The places on a track where the chart does not promise enough water, each at
 * the middle of its shallowest step.
 */
export const shallowsFor = (steps: readonly DepthStep[], depthFeet: number): Shallow[] => {
  const found: { worst: DepthRun; shallow: Shallow; end: Coordinates }[] = [];
  for (const { from, to, depths } of steps) {
    const short = depths.filter(([least]) => least < depthFeet);
    const [first] = short;
    if (first === undefined) continue;
    const worst = short.reduce((a, b) => shallower(a, b), first);
    const [start, end] = [pointAt(from), pointAt(to)];
    const nm = haversineNm(start, end) * shallowShare(short, depthFeet);
    const last = found.at(-1);
    const joins = last !== undefined && haversineNm(last.end, start) <= JOIN_WITHIN_NM;
    const middle = { lon: (from[0] + to[0]) / 2, lat: (from[1] + to[1]) / 2 };
    if (!joins || last === undefined) {
      found.push({ worst, end, shallow: { ...middle, leastFeet: worst[0], mostFeet: worst[1], nm } });
      continue;
    }
    const kept = shallower(last.worst, worst) === last.worst;
    last.shallow = kept
      ? { ...last.shallow, nm: last.shallow.nm + nm }
      : { ...middle, leastFeet: worst[0], mostFeet: worst[1], nm: last.shallow.nm + nm };
    if (!kept) last.worst = worst;
    last.end = end;
  }
  return found.map(({ shallow }) => shallow);
};

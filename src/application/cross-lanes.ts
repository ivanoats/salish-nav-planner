import { missesPassage, type LegToTrack } from "./find-leg-track";
import { polylineLengthNm, reversedOverlapNm, withoutSpurs } from "@/domain/geo";
import type { Location } from "@/domain/location";
import { meshPathCoordinates } from "@/domain/mesh-route";
import { hasReviewedCrossing, spansOnTrack, type Obstruction } from "@/domain/obstruction";
import type { RouteLeg } from "@/domain/route";
import type { LonLat } from "@/domain/route-line";
import { laneMiles, laneMilesBySegment, type LaneNetwork } from "@/domain/traffic-lanes";

/** Ignore a clipped corner shorter than this. */
const NEGLIGIBLE_NM = 0.05;
/** An edge touched for less than this is only rounding. */
const TOUCHING_NM = 0.001;
/** Lane stretches this close together are replaced as one. */
const JOIN_WITHIN_NM = 1;
/**
 * How much of the track to replace beyond each stretch, trying the least
 * first. Where the track enters a lane can be miles from a square crossing,
 * and going back for one makes a loop.
 */
const MARGINS_NM = [0, 2, 5, 10];
/** Replace more of the track only to save at least this much. */
const WORTH_WIDENING_NM = 0.5;
/** Refuse a repair that makes the whole track longer than this. */
const MAX_LENGTH_RATIO = 1.25;
/** Leave the usual track behind altogether only to save more than this share of it. */
const WORTH_SEARCHING = 0.1;

/** How much more of itself a new track may run back along than the usual one. */
const MAX_ADDED_BACKTRACK_NM = 0.05;

const asPoints = (line: readonly LonLat[]) => line.map(([lon, lat]) => ({ lon, lat }));
const lengthOf = (line: readonly LonLat[]) => polylineLengthNm(asPoints(line));

/** Miles from the start of a track to each of its points. */
const milesAt = (line: readonly LonLat[]): number[] => {
  const miles = [0];
  for (const [index, point] of line.slice(1).entries()) {
    miles.push((miles[index] ?? 0) + lengthOf([line[index] as LonLat, point]));
  }
  return miles;
};

/**
 * Index ranges of the track that need replacing, from open water to open
 * water, with `margin` miles more of the track at each end.
 */
const stretchesInLanes = (line: readonly LonLat[], network: LaneNetwork, margin: number): [number, number][] => {
  const bySegment = laneMilesBySegment(line, network.lanes);
  const miles = milesAt(line);
  const milesTo = (index: number) => miles[index] ?? 0;
  const stretches: [number, number][] = [];
  bySegment.forEach(({ nm }, index) => {
    if (nm <= TOUCHING_NM) return;
    const last = stretches.at(-1);
    if (last && milesTo(index) - milesTo(last[1]) <= JOIN_WITHIN_NM) last[1] = index + 1;
    else stretches.push([index, index + 1]);
  });
  const widened: [number, number][] = [];
  for (const [start, end] of stretches) {
    if (!bySegment.slice(start, end).some(({ obliqueNm }) => obliqueNm > TOUCHING_NM)) continue;
    const from = miles.findLastIndex((at, index) => index <= start && (at <= milesTo(start) - margin || index === 0));
    const found = miles.findIndex((at) => at >= milesTo(end) + margin);
    const to = found === -1 ? line.length - 1 : found;
    const last = widened.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else widened.push([from, to]);
  }
  return widened;
};

export interface LaneContext {
  readonly locationsBySlug: ReadonlyMap<string, Location>;
  readonly obstructions: readonly Obstruction[];
  /** Where the leg's named passages are. */
  readonly passagesOf: (leg: RouteLeg) => LegToTrack["passages"];
  /** Finds the leg's track on the lane network, with all the usual checks. */
  readonly resolve: (leg: RouteLeg) => RouteLeg;
}

/**
 * Replaces only the stretches in the lanes and keeps the rest of the track.
 * A new search can move water far from any lane, and it fails on some legs that
 * name Deception Pass, because the lines beside the lanes make it shorter to
 * go back out the same way.
 */
const repaired = (
  leg: RouteLeg,
  line: readonly LonLat[],
  network: LaneNetwork,
  { locationsBySlug, obstructions, passagesOf }: LaneContext,
  margin: number
): readonly LonLat[] | null => {
  // A chart review covers the whole line, so never splice into it.
  if (obstructions.some((span) => hasReviewedCrossing(span, leg))) return null;
  const domestic = [leg.from, leg.to].every((slug) => locationsBySlug.get(slug)?.region === "US");
  const endpoint = ([lon, lat]: LonLat) => ({ lon, lat, region: domestic ? "US" as const : "CA" as const });

  const joined: LonLat[] = [];
  let kept = 0;
  for (const [start, end] of stretchesInLanes(line, network, margin)) {
    const path = meshPathCoordinates(
      network.mesh, endpoint(line[start] as LonLat), endpoint(line[end] as LonLat));
    if (path === null) return null;
    joined.push(...line.slice(kept, start), ...path.slice(0, -1));
    kept = end;
  }
  joined.push(...line.slice(kept));
  const result = withoutSpurs(joined, ([lon, lat]) => ({ lon, lat }));

  const spans = (coordinates: readonly LonLat[]) =>
    spansOnTrack(obstructions, leg, asPoints(coordinates)).map(({ id }) => id).join();
  const sound = spans(result) === spans(line) &&
    !missesPassage({ passages: passagesOf(leg) }, asPoints(result)) &&
    lengthOf(result) <= lengthOf(line) * MAX_LENGTH_RATIO;
  return sound ? result : null;
};

/**
 * Redraws a leg so that it crosses shipping lanes at right angles.
 *
 * The leg must already have its usual track, checked against its bridges. That
 * track stands where it is fine as it is, or where no better one passes the
 * same checks. The leg's published distance never changes.
 */
export const crossLanesSquarely = (
  leg: RouteLeg,
  network: LaneNetwork,
  context: LaneContext
): RouteLeg => {
  const line = leg.track?.coordinates;
  if (line === undefined) return leg;
  const isSquare = (coordinates: readonly LonLat[]) =>
    laneMiles(coordinates, network.lanes).obliqueNm <= NEGLIGIBLE_NM;
  const turnsBack = (coordinates: readonly LonLat[]) =>
    reversedOverlapNm(asPoints(coordinates)) > reversedOverlapNm(asPoints(line)) + MAX_ADDED_BACKTRACK_NM;
  if (isSquare(line)) return leg;
  const unchanged: RouteLeg = { ...leg, laneCrossing: { square: false, extraNm: 0 } };
  if (leg.track?.source !== "mesh") return unchanged;

  const square = (candidate: RouteLeg | null) => {
    const { source, coordinates } = candidate?.track ?? {};
    if (candidate === null || coordinates === undefined || source !== "mesh") return null;
    if (!isSquare(coordinates) || turnsBack(coordinates)) return null;
    return { ...candidate, laneCrossing: { square: true, extraNm: lengthOf(coordinates) - lengthOf(line) } };
  };

  const repairs = MARGINS_NM.flatMap((margin) => {
    const coordinates = repaired(leg, line, network, context, margin);
    return square(coordinates && { ...leg, track: { source: "mesh", coordinates } }) ?? [];
  });
  const least = Math.min(...repairs.map(({ laneCrossing }) => laneCrossing.extraNm));
  const kept = repairs.find(({ laneCrossing }) => laneCrossing.extraNm <= least + WORTH_WIDENING_NM);
  const searched = square(context.resolve(leg));
  // Keep as much of the usual track as possible, unless that costs a detour.
  const best = kept && searched && kept.laneCrossing.extraNm - searched.laneCrossing.extraNm > lengthOf(line) * WORTH_SEARCHING
    ? searched
    : kept ?? searched;
  return best ?? unchanged;
};

/**
 * Remembers each redrawn leg. `rememberTracks` returns one object per leg and
 * mast height, so that object is the key.
 */
export const rememberLaneCrossings = (
  cross: (leg: RouteLeg, network: LaneNetwork, mastHeightFeet: number | undefined) => RouteLeg
): typeof cross => {
  const byNetwork = new WeakMap<LaneNetwork, WeakMap<RouteLeg, RouteLeg>>();
  return (leg, network, mastHeightFeet) => {
    const known = byNetwork.get(network) ?? new WeakMap<RouteLeg, RouteLeg>();
    byNetwork.set(network, known);
    const crossed = known.get(leg) ?? cross(leg, network, mastHeightFeet);
    known.set(leg, crossed);
    return crossed;
  };
};

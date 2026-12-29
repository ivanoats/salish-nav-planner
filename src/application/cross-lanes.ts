import { MAX_RETRACED_NM, retracesItself } from "./find-leg-track";
import { polylineLengthNm, reversedOverlapNm } from "@/domain/geo";
import type { Location } from "@/domain/location";
import { meshPathCoordinates } from "@/domain/mesh-route";
import { hasReviewedCrossing, spansOnTrack, type Obstruction } from "@/domain/obstruction";
import type { RouteLeg } from "@/domain/route";
import type { LonLat } from "@/domain/route-line";
import { laneMiles, laneMilesBySegment, type LaneNetwork } from "@/domain/traffic-lanes";

/** Ignore a clipped corner shorter than this. */
const NEGLIGIBLE_NM = 0.05;
/** Lane stretches this close together are replaced as one. */
const JOIN_WITHIN_NM = 1;
/** Refuse a repair that makes the whole track longer than this. */
const MAX_LENGTH_RATIO = 1.25;
/** Leave the usual track behind altogether only to save more than this share of it. */
const WORTH_SEARCHING = 0.1;

const asPoints = (line: readonly LonLat[]) => line.map(([lon, lat]) => ({ lon, lat }));
const lengthOf = (line: readonly LonLat[]) => polylineLengthNm(asPoints(line));

/** Index ranges of the track that need replacing, from open water to open water. */
const stretchesInLanes = (line: readonly LonLat[], network: LaneNetwork): [number, number][] => {
  const bySegment = laneMilesBySegment(line, network.lanes);
  const stretches: [number, number][] = [];
  bySegment.forEach(({ nm }, index) => {
    if (nm === 0) return;
    const last = stretches.at(-1);
    if (last && lengthOf(line.slice(last[1], index + 1)) <= JOIN_WITHIN_NM) last[1] = index + 1;
    else stretches.push([index, index + 1]);
  });
  return stretches.filter(([start, end]) =>
    bySegment.slice(start, end).some(({ obliqueNm }) => obliqueNm > 0));
};

export interface LaneContext {
  readonly locationsBySlug: ReadonlyMap<string, Location>;
  readonly obstructions: readonly Obstruction[];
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
  { locationsBySlug, obstructions }: LaneContext
): readonly LonLat[] | null => {
  // A chart review covers the whole line, so never splice into it.
  if (obstructions.some((span) => hasReviewedCrossing(span, leg))) return null;
  const domestic = [leg.from, leg.to].every((slug) => locationsBySlug.get(slug)?.region === "US");
  const endpoint = ([lon, lat]: LonLat) => ({ lon, lat, region: domestic ? "US" as const : "CA" as const });

  const result: LonLat[] = [];
  let kept = 0;
  for (const [start, end] of stretchesInLanes(line, network)) {
    const path = meshPathCoordinates(
      network.mesh, endpoint(line[start] as LonLat), endpoint(line[end] as LonLat));
    if (path === null) return null;
    result.push(...line.slice(kept, start), ...path.slice(0, -1));
    kept = end;
  }
  result.push(...line.slice(kept));

  const spans = (coordinates: readonly LonLat[]) =>
    spansOnTrack(obstructions, leg, asPoints(coordinates)).map(({ id }) => id).join();
  const sound = spans(result) === spans(line) &&
    lengthOf(result) <= lengthOf(line) * MAX_LENGTH_RATIO;
  return sound ? result : null;
};

/**
 * Redraws a leg so that it crosses shipping lanes at right angles.
 *
 * The leg must already have its usual track, checked against its bridges. That track stands where it is
 * fine as it is, or where no better one passes the same checks. The leg's
 * published distance never changes.
 */
export const crossLanesSquarely = (
  leg: RouteLeg,
  network: LaneNetwork,
  context: LaneContext
): RouteLeg => {
  const line = leg.track?.coordinates;
  const isSquare = (coordinates: readonly LonLat[]) =>
    laneMiles(coordinates, network.lanes).obliqueNm <= NEGLIGIBLE_NM;
  if (line === undefined || isSquare(line)) return leg;
  const unchanged: RouteLeg = { ...leg, laneCrossing: { square: false, extraNm: 0 } };
  if (leg.track?.source !== "mesh") return unchanged;

  const square = (candidate: RouteLeg | null) => {
    const { source, coordinates } = candidate?.track ?? {};
    if (candidate === null || coordinates === undefined || source !== "mesh" || !isSquare(coordinates)) return null;
    // A splice may reverse along only part of a longer step. Check both
    // the repaired track and the whole-leg alternative before exporting.
    if (retracesItself(coordinates) || reversedOverlapNm(asPoints(coordinates)) > MAX_RETRACED_NM) return null;
    return { ...candidate, laneCrossing: { square: true, extraNm: lengthOf(coordinates) - lengthOf(line) } };
  };

  const coordinates = repaired(leg, line, network, context);
  const kept = square(coordinates && { ...leg, track: { source: "mesh", coordinates } });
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

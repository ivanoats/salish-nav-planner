import { fitsTrack, shallowsFor, type Shallow } from "./depths.ts";
import { findTrack, missesPassage, worthCutting, type TrackRequest, type TrackResult } from "./find-track.ts";
import { polylineLengthNm, reversedOverlapNm, withoutSpurs } from "./geo.ts";
import { laneMiles, laneMilesBySegment, type LaneNetwork, type TrafficLanes } from "./lanes.ts";
import { depthsAlong, followsEdges, graphFor, graphForDepth, meshPathCoordinates, type MeshGraph } from "./mesh.ts";
import { spansOnTrack, type Span } from "./spans.ts";
import { toPoints, type LonLat } from "./types.ts";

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

const lengthOf = (line: readonly LonLat[]) => polylineLengthNm(toPoints(line));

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

const spansFor = ({ spans = [], reviewedSpanIds }: TrackRequest, line: readonly LonLat[]) =>
  spansOnTrack(spans, toPoints(line), reviewedSpanIds);

/**
 * Replaces only the stretches in the lanes and keeps the rest of the track.
 * A new search can move water far from any lane. It can also fail to get
 * through a narrow pass, because the lines beside the lanes make it shorter
 * to go back out the same way.
 */
const repaired = (
  request: TrackRequest,
  line: readonly LonLat[],
  network: LaneNetwork,
  margin: number
): readonly LonLat[] | null => {
  // A chart review covers the whole line, so never splice into it.
  if (request.reviewedSpanIds?.length) return null;
  const { from, to } = request;
  const mesh = graphForDepth(network.mesh, request.depthFeet);
  const region = from.region === to.region ? from.region : undefined;
  const endpoint = ([lon, lat]: LonLat) => ({ lon, lat, region });

  const joined: LonLat[] = [];
  let kept = 0;
  for (const [start, end] of stretchesInLanes(line, network, margin)) {
    const path = meshPathCoordinates(
      mesh, endpoint(line[start] as LonLat), endpoint(line[end] as LonLat));
    if (path === null) return null;
    joined.push(...line.slice(kept, start), ...path.slice(0, -1));
    kept = end;
  }
  joined.push(...line.slice(kept));
  const result = withoutSpurs(joined, ([lon, lat]) => ({ lon, lat }));

  const spanIds = (coordinates: readonly LonLat[]) =>
    spansFor(request, coordinates).map(({ id }) => id).join();
  const sound = spanIds(result) === spanIds(line) &&
    !missesPassage(request, toPoints(result)) &&
    lengthOf(result) <= lengthOf(line) * MAX_LENGTH_RATIO &&
    request.accepts?.(result) !== false;
  return sound ? result : null;
};

/** Whether a track meets shipping lanes only at right angles, if at all. */
export const crossesSquarely = (line: readonly LonLat[], lanes: TrafficLanes): boolean =>
  laneMiles(line, lanes).obliqueNm <= NEGLIGIBLE_NM;

export interface SquareTrack {
  readonly coordinates: readonly LonLat[];
  /** The spans it goes under. */
  readonly spans: readonly Span[];
  /** Where the chart does not promise the depth the request needs. */
  readonly shallows: readonly Shallow[];
  /** How much longer it is than the usual track. Negative when it is shorter. */
  readonly extraNm: number;
}

/**
 * Redraws a track so that it crosses shipping lanes at right angles.
 *
 * `line` is the usual track that `findTrack` gave for the same request.
 * The answer is null where no better track passes the same checks. Test
 * `crossesSquarely` first, since a track that needs no change gives null too.
 */
export const crossLanesSquarely = (
  request: TrackRequest,
  line: readonly LonLat[],
  network: LaneNetwork,
  /** Replaces the search of the lane network, for example with a cached one. */
  search: (mesh: MeshGraph, request: TrackRequest) => TrackResult = findTrack
): SquareTrack | null => {
  if (crossesSquarely(line, network.lanes)) return null;
  // Adding rails and removing shortcuts can both change the nearest vertex.
  // A redraw must start and finish at the same positions as the original.
  const endpoint = (point: LonLat, end: TrackRequest["from"]) =>
    ({ ...end, lon: point[0], lat: point[1], exact: true });
  const fixed = { ...request, from: endpoint(line[0]!, request.from), to: endpoint(line.at(-1)!, request.to) };
  const full = redrawn(fixed, line, network, search);
  const traced = network.tracedMesh?.();
  if (!traced || !network.withoutShortcuts || !followsEdges(traced, fixed.from, fixed.to, line)) return full;
  const original = redrawn(fixed, line, network.withoutShortcuts(), search);
  if (!original || !full) return original ?? full;
  return worthCutting(lengthOf(full.coordinates), lengthOf(original.coordinates)) ? full : original;
};

const redrawn = (
  request: TrackRequest,
  line: readonly LonLat[],
  network: LaneNetwork,
  search: (mesh: MeshGraph, request: TrackRequest) => TrackResult
): SquareTrack | null => {
  const turnsBack = (coordinates: readonly LonLat[]) =>
    reversedOverlapNm(toPoints(coordinates)) > reversedOverlapNm(toPoints(line)) + MAX_ADDED_BACKTRACK_NM;

  const { depthFeet, from, to } = request;
  const graph = graphFor(graphForDepth(network.mesh, depthFeet), from, to);
  const square = (coordinates: readonly LonLat[] | null): SquareTrack | null => {
    if (!coordinates || !crossesSquarely(coordinates, network.lanes) || turnsBack(coordinates)) return null;
    const steps = depthFeet === undefined ? [] : depthsAlong(graph, coordinates);
    if (depthFeet !== undefined && !fitsTrack(steps, coordinates, depthFeet)) return null;
    return {
      coordinates,
      spans: spansFor(request, coordinates),
      shallows: depthFeet === undefined ? [] : shallowsFor(steps, depthFeet),
      extraNm: lengthOf(coordinates) - lengthOf(line),
    };
  };

  const repairs = MARGINS_NM.flatMap((margin) => square(repaired(request, line, network, margin)) ?? []);
  const least = Math.min(...repairs.map(({ extraNm }) => extraNm));
  const kept = repairs.find(({ extraNm }) => extraNm <= least + WORTH_WIDENING_NM);
  const found = search(network.mesh, request);
  const searched = square(found.status === "found" ? found.coordinates : null);
  // Keep as much of the usual track as possible, unless that costs a detour.
  return kept && searched && kept.extraNm - searched.extraNm > lengthOf(line) * WORTH_SEARCHING
    ? searched
    : kept ?? searched;
};

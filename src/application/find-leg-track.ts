import { doubledBackNm, haversineNm, polylineLengthNm, projectOntoPolyline } from "@/domain/geo";
import type { Coordinates, Location } from "@/domain/location";
import {
  constrainedPathCoordinates,
  meshPathCoordinates,
  type MeshGraph,
  type MeshMark,
} from "@/domain/mesh-route";
import {
  BRIDGE_TRACK_OFFSET_NM,
  isKnownCrossing,
  spansOnTrack,
  type Obstruction,
} from "@/domain/obstruction";
import type { RouteLeg } from "@/domain/route";
import type { LonLat } from "@/domain/route-line";
import { strayFromSwinomishChannel } from "@/domain/swinomish-channel";

/** A track must come this close to every passage its leg names. */
export const NAMED_TRACK_OFFSET_NM = 1;

/**
 * How much longer or shorter than published a searched track may be. Tracks
 * that need no search run 2–29% long, because the tables cut corners.
 */
const MAX_LENGTH_DIFFERENCE = 0.25;
/**
 * A guessed fixed span is only dropped on closer evidence. A track this much
 * longer than published suggests the tables did go under it: Port Ludlow to
 * Port Townsend is published as 13 NM, and is 13.8 NM by the canal but
 * 15.8 NM around Marrowstone Island.
 */
const MAX_EXCESS_WITHOUT_SPAN = 0.15;
/** Short hops round badly, so allow this much whatever the percentage. */
const LENGTH_TOLERANCE_NM = 1;
/** Retracing more than this is a spur to a named point, not a passage. */
export const MAX_RETRACED_NM = 0.1;
/** How many times to search again after a track that retraces. */
const MAX_RETRACE_TRIES = 3;
/** Two passes this close are in the same water, even on separately traced lines. */
const SAME_WATER_NM = 0.05;

/**
 * Search a little inside the tolerance for points to reach and a little
 * outside it for spans to avoid. The checks on the whole track then agree
 * with the search despite measuring from a different origin.
 */
const SEARCH_MARGIN = 0.02;

const asPoints = (line: readonly LonLat[]) => line.map(([lon, lat]) => ({ lon, lat }));

export interface LegToTrack {
  readonly leg: RouteLeg;
  readonly from: Location;
  readonly to: Location;
  /** One list of positions per named passage. A track must pass them all. */
  readonly passages: readonly (readonly Coordinates[])[];
  readonly spans: readonly Obstruction[];
  /** Fixed spans this mast does not clear. */
  readonly tooLow: readonly Obstruction[];
}

export interface FoundTrack {
  readonly coordinates: readonly LonLat[];
  readonly spans: readonly Obstruction[];
  readonly nm: number;
}

const has = (spans: readonly Obstruction[], id: string) => spans.some((span) => span.id === id);

/** The leg's spans, counting a pair of alternative spans as the main one. */
export const spansOnLeg = (leg: RouteLeg, spans: readonly Obstruction[]): Obstruction[] => {
  const onLeg = spans.filter(({ id }) => leg.obstructionIds?.includes(id));
  return onLeg.filter(({ adjacentTo }) => adjacentTo === undefined || !has(onLeg, adjacentTo));
};

type Step = readonly [LonLat, LonLat];

/** The steps of a track over water it has already covered, either way. */
const retracedSteps = (line: readonly LonLat[]): Step[] => {
  const seen = new Set<string>();
  const again: Step[] = [];
  for (const [index, end] of line.entries()) {
    const start = line[index - 1];
    if (start === undefined) continue;
    const id = [start.join(","), end.join(",")].sort((a, b) => a.localeCompare(b)).join("|");
    if (seen.has(id)) again.push([start, end]);
    seen.add(id);
  }
  return again;
};

const stepsNm = (steps: readonly Step[]): number =>
  steps.reduce((total, step) => total + polylineLengthNm(asPoints(step)), 0);

export const retracesItself = (coordinates: readonly LonLat[]): boolean =>
  stepsNm(retracedSteps(coordinates)) > MAX_RETRACED_NM;

/**
 * Whether the track goes under a span and comes back out. Lines traced
 * separately to a point just past a bridge share no segment, so comparing
 * segments misses this. Away from bridges two close, opposite passes can be
 * right, because a boat may have to round a narrow spit to leave harbour.
 */
export const returnsUnderSpan = (
  line: readonly Coordinates[],
  onTrack: readonly Obstruction[]
): boolean => onTrack.some((span) => doubledBackNm(line, span, {
  withinNm: SAME_WATER_NM, nearNm: BRIDGE_TRACK_OFFSET_NM,
}) > MAX_RETRACED_NM);

const longestFor = (publishedNm: number) =>
  publishedNm + Math.max(LENGTH_TOLERANCE_NM, publishedNm * MAX_LENGTH_DIFFERENCE);

const matchesPublished = (
  nm: number,
  publishedNm: number,
  difference = MAX_LENGTH_DIFFERENCE
): boolean => Math.abs(nm - publishedNm) <= Math.max(LENGTH_TOLERANCE_NM, publishedNm * difference);

/** Whether the track skips a fixed span that the graph put on the leg. */
const dropsFixedSpan = ({ leg, spans }: LegToTrack, onTrack: readonly Obstruction[]): boolean =>
  spansOnLeg(leg, spans).some((span) => !span.opens && !has(onTrack, span.id));

export const missesPassage = ({ passages }: LegToTrack, line: readonly Coordinates[]): boolean =>
  passages.flat().some((point) =>
    (projectOntoPolyline(point, line)?.offsetNm ?? Infinity) > NAMED_TRACK_OFFSET_NM);

const knownSpans = ({ leg, spans }: LegToTrack): Obstruction[] => {
  const known = spans.filter((span) => isKnownCrossing(span, leg));
  return spans.filter((span) => has(known, span.id) ||
    (span.alongside !== undefined && has(known, span.alongside)));
};

/** The track, if it honours everything known about the leg. */
const checked = (request: LegToTrack, coordinates: readonly LonLat[] | null): FoundTrack | null => {
  if (coordinates === null || strayFromSwinomishChannel(request.leg, coordinates)) return null;
  const line = asPoints(coordinates);
  const spans = spansOnTrack(request.spans, request.leg, line);
  const nm = polylineLengthNm(line);
  const honest = !missesPassage(request, line) &&
    request.tooLow.every((span) => !has(spans, span.id)) &&
    knownSpans(request).every((span) => has(spans, span.id)) &&
    matchesPublished(nm, request.leg.nm,
      dropsFixedSpan(request, spans) ? MAX_EXCESS_WITHOUT_SPAN : MAX_LENGTH_DIFFERENCE) &&
    !retracesItself(coordinates) && !returnsUnderSpan(line, spans);
  return honest ? { coordinates, spans, nm } : null;
};

const avoiding = (spans: readonly Obstruction[]): MeshMark[] =>
  spans.map(({ lat, lon }) =>
    ({ lat, lon, withinNm: BRIDGE_TRACK_OFFSET_NM * (1 + SEARCH_MARGIN) }));

/** Middle of each passage, then each known span, without near duplicates. */
const marksToVisit = (request: LegToTrack): MeshMark[] => {
  const mark = ({ lat, lon }: Coordinates, nm: number): MeshMark =>
    ({ lat, lon, withinNm: nm * (1 - SEARCH_MARGIN) });
  const spans = knownSpans(request).map((span) => mark(span, BRIDGE_TRACK_OFFSET_NM));
  const passages = request.passages.flatMap((points) => {
    const middle = points[Math.floor(points.length / 2)];
    return middle === undefined ? [] : [mark(middle, NAMED_TRACK_OFFSET_NM)];
  });
  return [...spans, ...passages].filter((candidate, index, all) =>
    !all.slice(0, index).some((earlier) =>
      haversineNm(earlier, candidate) + earlier.withinNm <= candidate.withinNm));
};

/**
 * The first track that passes the checks. The shortest one can turn back along
 * its own line when another way is barely longer, so close the repeated steps
 * in one direction, then in the other, and search again.
 */
const findWithoutRetracing = (
  request: LegToTrack,
  search: (closedSteps: readonly Step[]) => readonly LonLat[] | null,
  closed: readonly Step[] = [],
  tries = MAX_RETRACE_TRIES
): FoundTrack | null => {
  const coordinates = search(closed);
  const track = checked(request, coordinates);
  if (track !== null || coordinates === null || tries === 0) return track;
  const again = retracedSteps(coordinates);
  const { nm } = request.leg;
  // Another search only finds costlier tracks, so stop at one already too long.
  if (stepsNm(again) <= MAX_RETRACED_NM || polylineLengthNm(asPoints(coordinates)) > longestFor(nm)) return null;
  const back = again.map(([start, end]): Step => [end, start]);
  const [first, second] = [again, back].map((steps) =>
    findWithoutRetracing(request, search, [...closed, ...steps], tries - 1));
  if (!first || !second) return first ?? second ?? null;
  return first.nm <= second.nm ? first : second;
};

/**
 * Searches for a track through every passage the leg names.
 *
 * It looks for one that keeps to the spans already on the leg and one that
 * may pass others. The published mileage says which of the two the tables
 * describe. Where they fit about equally well, stay clear of the bridge.
 */
export const searchTrack = (request: LegToTrack, mesh: MeshGraph): FoundTrack | null => {
  const { leg, from, to, spans, tooLow } = request;
  const onLeg = new Set(leg.obstructionIds ?? []);
  const unlisted = spans.filter(({ id, adjacentTo }) =>
    !onLeg.has(id) && !(adjacentTo !== undefined && onLeg.has(adjacentTo)));
  const visit = marksToVisit(request);
  const find = (avoid: readonly Obstruction[]) => findWithoutRetracing(request, (closedSteps) =>
    constrainedPathCoordinates(mesh, from, to, { avoid: avoiding(avoid), visit, closedSteps }));

  const clear = find([...unlisted, ...tooLow]);
  const under = find(tooLow);
  if (clear === null || under === null) return clear ?? under;
  const error = ({ nm }: FoundTrack) => Math.abs(nm - leg.nm);
  return error(clear) <= error(under) + LENGTH_TOLERANCE_NM ? clear : under;
};

/**
 * The low fixed spans standing in the way, when the water offers no other
 * way of about the published length. Empty when a way round exists.
 */
export const spansBlocking = (request: LegToTrack, mesh: MeshGraph): readonly string[] => {
  const { leg, from, to, spans, tooLow } = request;
  if (tooLow.length === 0) return [];
  const direct = meshPathCoordinates(mesh, from, to);
  if (direct === null) return [];
  const low = spansOnTrack(spans, leg, asPoints(direct)).filter(({ id }) => has(tooLow, id));
  if (low.length === 0) return [];
  const around = constrainedPathCoordinates(mesh, from, to, { avoid: avoiding(tooLow), visit: [] });
  return around !== null && matchesPublished(polylineLengthNm(asPoints(around)), leg.nm)
    ? []
    : low.map(({ id }) => id);
};

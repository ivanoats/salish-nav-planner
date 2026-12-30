import { fitsTrack, shallowsFor, type Shallow } from "./depths.ts";
import { doubledBackNm, haversineNm, polylineLengthNm, projectOntoPolyline } from "./geo.ts";
import {
  constrainedPathCoordinates,
  depthsAlong,
  graphFor,
  graphForDepth,
  meshPathCoordinates,
  reviewedPathCoordinates,
  snappedEnds,
  type MeshGraph,
  type MeshMark,
} from "./mesh.ts";
import { blocksPassage, spanOffsetNm, spansOnTrack, type Span } from "./spans.ts";
import { toPoints, type Coordinates, type Endpoint, type LonLat } from "./types.ts";

/** A track must come this close to every passage in the request. */
export const PASSAGE_OFFSET_NM = 1;

/**
 * How much longer or shorter than expected a searched track may be. Published
 * tables cut corners, so an honest track runs up to 29% longer than they say.
 */
const MAX_LENGTH_DIFFERENCE = 0.25;
/**
 * An expected fixed span is only dropped on closer evidence. A track this much
 * longer than expected suggests the mileage did go under it: Port Ludlow to
 * Port Townsend is published as 13 NM, and is 13.8 NM by the canal but
 * 15.8 NM around Marrowstone Island.
 */
const MAX_EXCESS_WITHOUT_SPAN = 0.15;
/** Short hops round badly, so allow this much whatever the percentage. */
const LENGTH_TOLERANCE_NM = 1;
/** Retracing more than this is a spur to a named point, not a passage. */
const MAX_RETRACED_NM = 0.1;
/** How many times to search again after a track that retraces. */
const MAX_RETRACE_TRIES = 3;
/**
 * Leave the traced lines for shortcuts only to save this many miles and this
 * share of the track. The traced lines keep to named channels.
 */
const WORTH_CUTTING_NM = 0.5;
const WORTH_CUTTING = 0.03;
export const worthCutting = (candidate: number, traced: number) =>
  traced - candidate >= Math.max(WORTH_CUTTING_NM, traced * WORTH_CUTTING);
/** Two passes this close are in the same water, even on separately traced lines. */
const SAME_WATER_NM = 0.05;

/**
 * Search a little inside the tolerance for points to reach and a little
 * outside it for spans to avoid. The checks on the whole track then agree
 * with the search despite measuring from a different origin.
 */
const SEARCH_MARGIN = 0.02;

export interface TrackRequest {
  readonly from: Endpoint;
  readonly to: Endpoint;
  /** One list of positions per passage to go through. A track must pass them all. */
  readonly passages?: readonly (readonly Coordinates[])[];
  /** Every bridge and cable in the area. */
  readonly spans?: readonly Span[];
  /** Height that has to fit under a fixed span, with any safety margin included. */
  readonly airDraftFeet?: number;
  /**
   * Charted depth the boat needs in feet, with any margin under the keel
   * included. Water that may be shallower costs more, and water that is
   * shallower throughout is closed except within half a mile of an end.
   */
  readonly depthFeet?: number;
  /**
   * Published distance between the ends. A searched track must then be about
   * this long. Leave it out to take the shortest track that fits.
   */
  readonly expectedNm?: number;
  /**
   * Spans the track should go under, if a source other than the network says
   * so. Leave it out where nothing is known. An empty list means none.
   */
  readonly expectedSpanIds?: readonly string[];
  /** Spans a track has to go under. */
  readonly requiredSpanIds?: readonly string[];
  /**
   * Spans whose crossing was checked on a chart. Naming one allows only the
   * network's own reviewed line between these exact ends.
   */
  readonly reviewedSpanIds?: readonly string[];
  /** Turns down a track for a reason of the caller's own. */
  readonly accepts?: (line: readonly LonLat[]) => boolean;
}

export interface FoundTrack {
  readonly status: "found";
  readonly coordinates: readonly LonLat[];
  /** The spans it goes under. */
  readonly spans: readonly Span[];
  readonly nm: number;
  /** Where the chart does not promise `depthFeet`. Empty without a `depthFeet`. */
  readonly shallows: readonly Shallow[];
}

export type TrackResult =
  | FoundTrack
  /** The only water runs under these fixed spans or over these shallows, and the boat does not fit. */
  | {
    readonly status: "blocked";
    readonly spans: readonly Span[];
    /** The shallows on the only water there is, where depth is what blocks it. */
    readonly shallows: readonly Shallow[];
  }
  /** The network has no track that fits the request. */
  | { readonly status: "none" };

const has = (spans: readonly Span[], id: string) => spans.some((span) => span.id === id);

const spansOf = ({ spans = [] }: TrackRequest): readonly Span[] => spans;

const tooLowFor = ({ spans = [], airDraftFeet }: TrackRequest): Span[] =>
  airDraftFeet === undefined ? [] : spans.filter((span) => blocksPassage(span, airDraftFeet));

/** The expected spans, counting a pair of adjacent spans as the main one. */
const expectedSpans = ({ spans = [], expectedSpanIds = [] }: TrackRequest): Span[] => {
  const expected = spans.filter(({ id }) => expectedSpanIds.includes(id));
  return expected.filter(({ adjacentTo }) => adjacentTo === undefined || !has(expected, adjacentTo));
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
  steps.reduce((total, step) => total + polylineLengthNm(toPoints(step)), 0);

/**
 * Whether the track goes under a span and comes back out. Lines traced
 * separately to a point just past a bridge share no segment, so comparing
 * segments misses this. Away from bridges two close, opposite passes can be
 * right, because a boat may have to round a narrow spit to leave harbour.
 */
const returnsUnderSpan = (
  line: readonly Coordinates[],
  onTrack: readonly Span[]
): boolean => onTrack.some((span) => doubledBackNm(line, span, {
  withinNm: SAME_WATER_NM, nearNm: spanOffsetNm(span),
}) > MAX_RETRACED_NM);

const longestFor = (expectedNm: number) =>
  expectedNm + Math.max(LENGTH_TOLERANCE_NM, expectedNm * MAX_LENGTH_DIFFERENCE);

const matchesExpected = (
  nm: number,
  expectedNm: number | undefined,
  difference = MAX_LENGTH_DIFFERENCE
): boolean => expectedNm === undefined ||
  Math.abs(nm - expectedNm) <= Math.max(LENGTH_TOLERANCE_NM, expectedNm * difference);

/** How far a track is from the expected mileage. Without one, shorter is better. */
const missBy = ({ expectedNm = 0 }: TrackRequest, { nm }: Track): number => Math.abs(nm - expectedNm);

/** Whether the track skips a fixed span that the request expects. */
const dropsFixedSpan = (request: TrackRequest, onTrack: readonly Span[]): boolean =>
  expectedSpans(request).some((span) => !span.opens && !has(onTrack, span.id));

export const missesPassage = ({ passages = [] }: Pick<TrackRequest, "passages">, line: readonly Coordinates[]): boolean =>
  passages.flat().some((point) =>
    (projectOntoPolyline(point, line)?.offsetNm ?? Infinity) > PASSAGE_OFFSET_NM);

const requiredSpans = ({ spans = [], requiredSpanIds = [] }: TrackRequest): Span[] =>
  spans.filter(({ id, alongside }) => requiredSpanIds.includes(id) ||
    (alongside !== undefined && requiredSpanIds.includes(alongside)));

const measured = (request: TrackRequest, coordinates: readonly LonLat[]) => {
  const line = toPoints(coordinates);
  const spans = spansOnTrack(spansOf(request), line, request.reviewedSpanIds);
  return { line, spans, nm: polylineLengthNm(line) };
};

/** A found track before its shallows are listed. */
type Track = Omit<FoundTrack, "shallows">;

/** The track, if it honours the whole request. */
const checked = (request: TrackRequest, coordinates: readonly LonLat[] | null): Track | null => {
  if (coordinates === null || request.accepts?.(coordinates) === false) return null;
  const { line, spans, nm } = measured(request, coordinates);
  const honest = !missesPassage(request, line) &&
    tooLowFor(request).every((span) => !has(spans, span.id)) &&
    requiredSpans(request).every((span) => has(spans, span.id)) &&
    matchesExpected(nm, request.expectedNm,
      dropsFixedSpan(request, spans) ? MAX_EXCESS_WITHOUT_SPAN : MAX_LENGTH_DIFFERENCE) &&
    stepsNm(retracedSteps(coordinates)) <= MAX_RETRACED_NM && !returnsUnderSpan(line, spans);
  return honest ? { status: "found", coordinates, spans, nm } : null;
};

/**
 * The shortest or reviewed line, if it keeps to the passages and spans asked
 * for. Its length is not compared with the expected one, because a mileage
 * is weaker evidence than a line that agrees on everything else.
 */
const checkedDirect = (request: TrackRequest, coordinates: readonly LonLat[]): Track | null => {
  if (request.accepts?.(coordinates) === false) return null;
  const { line, spans, nm } = measured(request, coordinates);
  const expected = request.expectedSpanIds === undefined ? null : expectedSpans(request);
  const asExpected = expected === null ||
    (expected.every((span) => spans.includes(span)) &&
      spans.every((span) => span.trackOnly || expected.includes(span)));
  const honest = asExpected && requiredSpans(request).every((span) => has(spans, span.id)) &&
    !missesPassage(request, line) &&
    tooLowFor(request).every((span) => !has(spans, span.id)) && !returnsUnderSpan(line, spans);
  return honest ? { status: "found", coordinates, spans, nm } : null;
};

const avoiding = (spans: readonly Span[]): MeshMark[] =>
  spans.map((span) =>
    ({ lat: span.lat, lon: span.lon, withinNm: spanOffsetNm(span) * (1 + SEARCH_MARGIN) }));

/** Each required span, then the middle of each passage, without near duplicates. */
const marksToVisit = (request: TrackRequest): MeshMark[] => {
  const mark = ({ lat, lon }: Coordinates, nm: number): MeshMark =>
    ({ lat, lon, withinNm: nm * (1 - SEARCH_MARGIN) });
  const spans = requiredSpans(request).map((span) => mark(span, spanOffsetNm(span)));
  const passages = (request.passages ?? []).flatMap((points) => {
    const middle = points[Math.floor(points.length / 2)];
    return middle === undefined ? [] : [mark(middle, PASSAGE_OFFSET_NM)];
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
  request: TrackRequest,
  search: (closedSteps: readonly Step[]) => readonly LonLat[] | null,
  closed: readonly Step[] = [],
  tries = MAX_RETRACE_TRIES
): Track | null => {
  const coordinates = search(closed);
  const track = checked(request, coordinates);
  if (track !== null || coordinates === null || tries === 0) return track;
  const again = retracedSteps(coordinates);
  const longest = request.expectedNm === undefined ? Infinity : longestFor(request.expectedNm);
  // Another search only finds costlier tracks, so stop at one already too long.
  if (stepsNm(again) <= MAX_RETRACED_NM || polylineLengthNm(toPoints(coordinates)) > longest) return null;
  const back = again.map(([start, end]): Step => [end, start]);
  const [first, second] = [again, back].map((steps) =>
    findWithoutRetracing(request, search, [...closed, ...steps], tries - 1));
  if (!first || !second) return first ?? second ?? null;
  return missBy(request, first) <= missBy(request, second) ? first : second;
};

/**
 * Searches for a track through every passage.
 *
 * It looks for one that keeps to the expected spans and one that may pass
 * others, then takes the one closer to the expected mileage. Without a
 * mileage it takes the shorter. Where they fit about equally well, stay
 * clear of the bridge.
 */
const searchTrack = (request: TrackRequest, mesh: MeshGraph): Track | null => {
  const { from, to, expectedSpanIds = [] } = request;
  const expected = new Set(expectedSpanIds);
  const tooLow = tooLowFor(request);
  const unlisted = spansOf(request).filter(({ id, adjacentTo, trackOnly }) =>
    !trackOnly && !expected.has(id) && !(adjacentTo !== undefined && expected.has(adjacentTo)));
  const visit = marksToVisit(request);
  const find = (avoid: readonly Span[]) => findWithoutRetracing(request, (closedSteps) =>
    constrainedPathCoordinates(mesh, from, to, { avoid: avoiding(avoid), visit, closedSteps }));

  const clear = find([...unlisted, ...tooLow]);
  const under = find(tooLow);
  if (clear === null || under === null) return clear ?? under;
  return missBy(request, clear) <= missBy(request, under) + LENGTH_TOLERANCE_NM ? clear : under;
};

/**
 * The low fixed spans standing in the way, when the water offers no other
 * way of about the expected length. Empty when a way round exists.
 */
const spansBlocking = (request: TrackRequest, mesh: MeshGraph, direct: readonly LonLat[]): readonly Span[] => {
  const { from, to, expectedNm } = request;
  const tooLow = tooLowFor(request);
  if (tooLow.length === 0) return [];
  const low = measured(request, direct).spans.filter(({ id }) => has(tooLow, id));
  if (low.length === 0) return [];
  const around = constrainedPathCoordinates(mesh, from, to, { avoid: avoiding(tooLow), visit: [] });
  if (around === null) return low;
  // A way round that leaves out a passage the request names is another trip.
  const line = toPoints(around);
  return matchesExpected(polylineLengthNm(line), expectedNm) && !missesPassage(request, line) ? [] : low;
};

/**
 * Finds a track through the water that fits the request.
 *
 * It takes the shortest line where that agrees with the passages and spans,
 * and searches for one that does where it disagrees. Shortcuts are used only
 * where they save enough, or where nothing else fits.
 */
export const findTrack = (network: MeshGraph, request: TrackRequest): TrackResult => {
  const { depthFeet } = request;
  if (depthFeet === undefined) return search(network, request);
  const mesh = graphForDepth(network, depthFeet);
  const checkedDepth = (candidate: FoundTrack, graph: MeshGraph): TrackResult => {
    const steps = depthsAlong(graphFor(graph, request.from, request.to), candidate.coordinates);
    const shallows = shallowsFor(steps, depthFeet);
    return fitsTrack(steps, candidate.coordinates, depthFeet)
      ? { ...candidate, shallows }
      : { status: "blocked", spans: [], shallows };
  };
  const result = search(mesh, request);
  const deep = result.status === "found" ? checkedDepth(result, mesh) : result;
  if (deep.status === "found" && matchesExpected(deep.nm, request.expectedNm)) return deep;
  // A depth penalty can make a long detour cheaper than crossing an
  // uncertain band. Keep the usual route if it passes all hard limits.
  const usual = search(network, request);
  if (usual.status !== "found") return deep.status === "none" ? usual : deep;
  return deep.status === "found" && matchesExpected(deep.nm, usual.nm) ? deep : checkedDepth(usual, network);
};

/** Uses shortcuts only where they save enough, or where nothing else fits. */
function search(mesh: MeshGraph, request: TrackRequest): TrackResult {
  if (!mesh.withoutShortcuts || request.reviewedSpanIds?.length) return findOn(mesh, request);
  const ends = snappedEnds(mesh, request.from, request.to);
  if (!ends) return { status: "none" };
  const fixed = { ...request, ...ends };
  const result = findOn(mesh, fixed);
  const traced = findOn(mesh.withoutShortcuts(), fixed);
  if (traced.status !== "found") {
    if (result.status === "found") return result;
    // An end can lie nearest to a shortcut that does not fit the request.
    const resnapped = findOn(mesh.withoutShortcuts(), request);
    return resnapped.status === "found" ? resnapped : result;
  }
  // Shortcuts can also leave nothing that fits, by making it shorter to touch
  // a passage and turn back than to go through.
  return result.status === "found" && worthCutting(result.nm, traced.nm)
    ? result
    : traced;
}

function findOn(mesh: MeshGraph, request: TrackRequest): TrackResult {
  const { from, to, reviewedSpanIds = [], requiredSpanIds = [], spans = [] } = request;
  if (requiredSpanIds.some((id) => !has(spans, id))) return { status: "none" };

  // A line that is not the reviewed one can pass near the bridge while it
  // crosses land, so nothing else may stand in for it.
  const requiresReview = reviewedSpanIds.length > 0;
  const direct = requiresReview
    ? reviewedPathCoordinates(mesh, from, to)
    : meshPathCoordinates(mesh, from, to);
  if (!direct) return { status: "none" };
  const track = checkedDirect(request, direct) ?? (requiresReview ? null : searchTrack(request, mesh));
  if (track) return { ...track, shallows: [] };
  const blocking = requiresReview ? [] : spansBlocking(request, mesh, direct);
  return blocking.length > 0 ? { status: "blocked", spans: blocking, shallows: [] } : { status: "none" };
}

import { projectOntoPolyline } from "./geo";
import type { Coordinates } from "./location";
import type { RouteLeg } from "./route";
import { normalizeName } from "./slug";

/** What decides which spans a leg passes: its ends and the passages it names. */
type LegPassages = Pick<RouteLeg, "from" | "to" | "via">;

/**
 * Something you have to fit *under*. Bridges mostly, plus the occasional
 * overhead cable.
 *
 * The distance tables know nothing about air draft, so without this a
 * plan will happily send a 60-foot rig through the Port Townsend Canal
 * and under its 57.7-foot fixed span. Height is the one constraint where
 * being slightly wrong is not a matter of a longer day.
 */
export interface Obstruction extends Coordinates {
  readonly id: string;
  readonly name: string;
  /** The locks separate the railroad bridge from the spans east of Salmon Bay. */
  readonly shipCanalSection?: "sound-to-locks" | "locks-to-lake";
  /** Nearby alternative span, bypassed only on a reviewed crossing of the named span. */
  readonly adjacentTo?: string;
  /** Id of a span on the same stretch of water, so that a leg passes both or neither. */
  readonly alongside?: string;
  /** Names as they appear in the scraped `via` notes, e.g. "Ballard Locks". */
  readonly aliases?: readonly string[];
  /** The optional via name distinguishes alternate passages between the same harbours. */
  readonly reviewedPairs?: readonly (readonly [from: string, to: string, via?: string])[];
  /**
   * Vertical clearance in feet at mean high water, with the span closed.
   * Real clearance is usually a little more, since the tide is rarely at
   * MHW — which is margin in your favour, so it stays out of the maths.
   */
  readonly clearanceFeet: number;
  /**
   * True for a bascule, swing or lift span that opens on request or on a
   * schedule. An opening bridge is a delay and a radio call, not a
   * barrier, so it never blocks a route — it's reported instead.
   */
  readonly opens: boolean;
  readonly note?: string;
  /** Show the note on any leg whose mesh track passes the span, not only on reviewed pairs. */
  readonly noteOnTrack?: boolean;
}

export const hasReviewedCrossing = (
  span: Obstruction,
  leg: LegPassages
): boolean => span.reviewedPairs?.some(([a, b, via]) => {
  const matches = (leg.from === a && leg.to === b) || (leg.from === b && leg.to === a);
  return matches && (via === undefined || leg.via.some((name) => normalizeName(name) === normalizeName(via)));
}) ?? false;

export const bypassesAdjacentSpan = (
  span: Obstruction,
  leg: LegPassages,
  spans: readonly Obstruction[]
): boolean => span.adjacentTo !== undefined && spans.some(
  (other) => other.id === span.adjacentTo && hasReviewedCrossing(other, leg)
);

// A straight line between Puget Sound ports can cut across Seattle.
// The only inland stops in the tables beyond the locks are east of
// Montlake. See US Coast Pilot 10, chapter 8, paragraphs 204 and 217.
const lakeWashingtonStops = new Set([
  "union_bay", "carillon_point", "coulon_beach", "kenmore", "kirkland", "parkshore_marina",
]);

const crossesShipCanalSection = (
  section: Obstruction["shipCanalSection"],
  leg: Pick<RouteLeg, "from" | "to">
): boolean => {
  if (!section) return false;
  const beyond = (slug: string) => lakeWashingtonStops.has(slug) ||
    (section === "sound-to-locks" && slug === "ballard_locks");
  return beyond(leg.from) !== beyond(leg.to);
};

/**
 * Whether something better than a guess puts this leg under the span: the
 * route table names it, a chart review did, or no other water leads there.
 * Every other span on a leg was inferred from a straight line passing close.
 */
export const isKnownCrossing = (
  span: Obstruction,
  leg: LegPassages
): boolean => {
  const names = new Set([span.name, ...(span.aliases ?? [])].map(normalizeName));
  return crossesShipCanalSection(span.shipCanalSection, leg) ||
    hasReviewedCrossing(span, leg) ||
    leg.via.some((name) => names.has(normalizeName(name)));
};

/** A track this close to a span counts as passing it. */
export const BRIDGE_TRACK_OFFSET_NM = 0.25;

/**
 * The spans a track goes under. Deception Pass and Canoe Pass lie either
 * side of one small island, close enough for a line through one to fall
 * within range of both, so of such a pair only the nearer counts.
 */
export const spansOnTrack = (
  spans: readonly Obstruction[],
  leg: LegPassages,
  line: readonly Coordinates[]
): Obstruction[] => {
  const offsets = new Map(
    spans.map((span) => [span.id, projectOntoPolyline(span, line)?.offsetNm ?? Infinity])
  );
  const offsetOf = (id: string) => offsets.get(id) ?? Infinity;
  return spans.filter((span) =>
    offsetOf(span.id) <= BRIDGE_TRACK_OFFSET_NM &&
    !bypassesAdjacentSpan(span, leg, spans) &&
    !(span.adjacentTo !== undefined && offsetOf(span.adjacentTo) < offsetOf(span.id)) &&
    !spans.some((other) => other.adjacentTo === span.id && offsetOf(other.id) < offsetOf(span.id))
  );
};

/** The note to warn with, if this leg is known to go under the span. */
export const crossingNote = (
  span: Obstruction,
  leg: Pick<RouteLeg, "from" | "to" | "via" | "track">
): string | undefined =>
  hasReviewedCrossing(span, leg) || (span.noteOnTrack === true && leg.track?.source === "mesh")
    ? span.note
    : undefined;

/** A common sloop; deliberately low enough that the control gets noticed. */
export const DEFAULT_MAST_HEIGHT_FEET = 50;
export const MIN_MAST_HEIGHT_FEET = 0;
export const MAX_MAST_HEIGHT_FEET = 200;

/**
 * Added to the stated mast height before comparing against a clearance.
 *
 * Masthead gear — VHF whip, windvane, anchor light — is rarely counted
 * when someone says "fifty feet", and a published clearance is a nominal
 * figure rather than a survey. Three feet is small enough not to rule out
 * passages that genuinely fit and large enough to cover the usual gap
 * between what's on the spec sheet and what's actually up there.
 */
export const AIR_DRAFT_MARGIN_FEET = 3;

export const clampMastHeight = (feet: number): number =>
  Number.isFinite(feet)
    ? Math.min(MAX_MAST_HEIGHT_FEET, Math.max(MIN_MAST_HEIGHT_FEET, feet))
    : MIN_MAST_HEIGHT_FEET;

/** Height that actually has to fit, including the margin above. */
export const airDraftFor = (mastHeightFeet: number): number =>
  mastHeightFeet + AIR_DRAFT_MARGIN_FEET;

/** Whether the rig fits under this span as it stands. */
export const clearsUnder = (obstruction: Obstruction, mastHeightFeet: number): boolean =>
  obstruction.clearanceFeet >= airDraftFor(mastHeightFeet);

/**
 * Whether this obstruction makes a route impassable. Only fixed spans
 * can: an opening bridge that you don't fit under is still a bridge you
 * get through.
 */
export const blocksPassage = (obstruction: Obstruction, mastHeightFeet: number): boolean =>
  !obstruction.opens && !clearsUnder(obstruction, mastHeightFeet);

/** How an obstruction bears on a particular boat. */
export type ClearanceVerdict = "clears" | "opens" | "blocked";

export const clearanceVerdict = (
  obstruction: Obstruction,
  mastHeightFeet: number
): ClearanceVerdict => {
  if (clearsUnder(obstruction, mastHeightFeet)) return "clears";
  return obstruction.opens ? "opens" : "blocked";
};

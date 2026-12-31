import { projectOntoPolyline } from "./geo.ts";
import type { Coordinates } from "./types.ts";

/** A bridge or cable that a boat has to fit under. */
export interface Span extends Coordinates {
  readonly id: string;
  /** Vertical clearance in feet, with the span closed. */
  readonly clearanceFeet: number;
  /** True for a span that opens. It blocks a track only above its `openClearanceFeet`. */
  readonly opens: boolean;
  /** Vertical clearance in feet with the span open, where that has a limit, as under a lift bridge. */
  readonly openClearanceFeet?: number;
  /**
   * Id of the main span beside this one, where a small island splits the
   * channel. A track through either passes close to both. Set it on the side
   * span only, never on both.
   */
  readonly adjacentTo?: string;
  /** Id of a span on the same stretch of water, so that a track passes both or neither. */
  readonly alongside?: string;
  /** How close a track has to come to count as passing it, where `SPAN_TRACK_OFFSET_NM` is too wide. */
  readonly withinNm?: number;
  /**
   * True where only the track can tell whether it goes under this span. The
   * span is then never held against a track for missing from `expectedSpanIds`.
   */
  readonly trackOnly?: boolean;
}

/** A track this close to a span counts as passing it. */
export const SPAN_TRACK_OFFSET_NM = 0.25;

export const spanOffsetNm = ({ withinNm = SPAN_TRACK_OFFSET_NM }: Pick<Span, "withinNm">): number => withinNm;

type Clearance = Pick<Span, "clearanceFeet" | "opens" | "openClearanceFeet">;

/** The most height the span ever leaves, open if it opens. */
export const greatestClearanceFeet = ({ clearanceFeet, opens, openClearanceFeet = Infinity }: Clearance): number =>
  opens ? openClearanceFeet : clearanceFeet;

/** Whether a boat this tall can never pass the span, even open. */
export const blocksPassage = (span: Clearance, airDraftFeet: number): boolean =>
  greatestClearanceFeet(span) < airDraftFeet;

/**
 * The spans a track goes under. Of two adjacent spans only the nearer
 * counts, or the main one where it is listed as reviewed.
 */
export const spansOnTrack = (
  spans: readonly Span[],
  line: readonly Coordinates[],
  reviewedSpanIds: readonly string[] = []
): Span[] => {
  // A span out of its own reach is not on the track, and so is no rival to one beside it.
  const offsets = new Map(spans.flatMap((span) => {
    const offsetNm = projectOntoPolyline(span, line)?.offsetNm ?? Infinity;
    return offsetNm <= spanOffsetNm(span) ? [[span.id, offsetNm] as const] : [];
  }));
  const offsetOf = (id: string) => offsets.get(id) ?? Infinity;
  const reviewedOnTrack = (id: string) => reviewedSpanIds.includes(id) && offsets.has(id);
  return spans.filter(({ id, adjacentTo }) => {
    if (!offsets.has(id)) return false;
    if (adjacentTo !== undefined && (reviewedOnTrack(adjacentTo) || offsetOf(adjacentTo) < offsetOf(id))) {
      return false;
    }
    return reviewedOnTrack(id) ||
      !spans.some((other) => other.adjacentTo === id && offsetOf(other.id) < offsetOf(id));
  });
};

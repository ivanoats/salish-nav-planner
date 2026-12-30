import { projectOntoPolyline } from "./geo.ts";
import type { Coordinates } from "./types.ts";

/** A bridge or cable that a boat has to fit under. */
export interface Span extends Coordinates {
  readonly id: string;
  /** Vertical clearance in feet, with the span closed. */
  readonly clearanceFeet: number;
  /** True for a span that opens. It never blocks a track. */
  readonly opens: boolean;
  /**
   * Id of the main span beside this one, where a small island splits the
   * channel. A track through either passes close to both.
   */
  readonly adjacentTo?: string;
  /** Id of a span on the same stretch of water, so that a track passes both or neither. */
  readonly alongside?: string;
}

/** A track this close to a span counts as passing it. */
export const SPAN_TRACK_OFFSET_NM = 0.25;

/** Whether the span is fixed and too low for a boat this tall. */
export const blocksPassage = (
  span: Pick<Span, "clearanceFeet" | "opens">,
  airDraftFeet: number
): boolean => !span.opens && span.clearanceFeet < airDraftFeet;

/**
 * The spans a track goes under. Of two adjacent spans only the nearer
 * counts, or the main one where it is listed as reviewed.
 */
export const spansOnTrack = (
  spans: readonly Span[],
  line: readonly Coordinates[],
  reviewedSpanIds: readonly string[] = []
): Span[] => {
  const offsets = new Map(
    spans.map((span) => [span.id, projectOntoPolyline(span, line)?.offsetNm ?? Infinity])
  );
  const offsetOf = (id: string) => offsets.get(id) ?? Infinity;
  return spans.filter((span) =>
    offsetOf(span.id) <= SPAN_TRACK_OFFSET_NM &&
    !(span.adjacentTo !== undefined && reviewedSpanIds.includes(span.adjacentTo)) &&
    !(span.adjacentTo !== undefined && offsetOf(span.adjacentTo) < offsetOf(span.id)) &&
    !spans.some((other) => other.adjacentTo === span.id && offsetOf(other.id) < offsetOf(span.id))
  );
};

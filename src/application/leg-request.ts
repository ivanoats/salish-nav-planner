import type { SquareTrack, FoundTrack, TrackRequest } from "@ivanoats/water-routing";
import type { Location } from "@/domain/location";
import { airDraftFor, hasReviewedCrossing, isKnownCrossing, type Obstruction } from "@/domain/obstruction";
import { depthFor } from "@/domain/draft";
import type { RouteLeg } from "@/domain/route";
import { strayFromSwinomishChannel } from "@/domain/swinomish-channel";

export interface LegToTrack {
  readonly leg: RouteLeg;
  readonly from: Location;
  readonly to: Location;
  /** One list of positions per named passage. */
  readonly passages: NonNullable<TrackRequest["passages"]>;
  readonly obstructions: readonly Obstruction[];
  readonly mastHeightFeet: number | undefined;
  readonly draftFeet?: number;
}

// A named approach promises a particular endpoint in the itinerary and
// GPX. Never silently move it to a neighbouring vertex of a stale mesh.
const endpointAt = ({ lat, lon, region, itineraryName }: Location) =>
  ({ lat, lon, region, exact: itineraryName !== undefined });

const idsOf = (spans: readonly { readonly id: string }[]) => spans.map(({ id }) => id);

/**
 * What the routing engine needs to know about a leg. The rules for single
 * harbours and the names in the route tables stay on this side.
 */
export const requestForLeg = (
  { leg, from, to, passages, obstructions, mastHeightFeet, draftFeet }: LegToTrack
): TrackRequest => ({
  from: endpointAt(from),
  to: endpointAt(to),
  passages,
  spans: obstructions,
  airDraftFeet: mastHeightFeet === undefined ? undefined : airDraftFor(mastHeightFeet),
  depthFeet: draftFeet === undefined ? undefined : depthFor(draftFeet),
  expectedNm: leg.nm,
  expectedSpanIds: leg.obstructionIds ?? [],
  requiredSpanIds: idsOf(obstructions.filter((span) => isKnownCrossing(span, leg))),
  reviewedSpanIds: idsOf(obstructions.filter((span) => hasReviewedCrossing(span, leg))),
  accepts: (line) => !strayFromSwinomishChannel(leg, line),
});

/** The leg with its track, listing the spans and shallows that the track passes. */
export const trackedLeg = (
  leg: RouteLeg,
  { coordinates, spans, shallows }: Pick<FoundTrack | SquareTrack, "coordinates" | "spans" | "shallows">
): RouteLeg => ({ ...leg, obstructionIds: idsOf(spans), shallows, track: { source: "mesh", coordinates } });

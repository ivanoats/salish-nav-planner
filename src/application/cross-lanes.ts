import {
  crossesSquarely,
  crossLanesSquarely as redrawSquarely,
  type LaneNetwork,
  type TrackRequest,
} from "@ivanoats/water-routing";
import { trackedLeg } from "@/application/leg-request";
import type { RouteLeg } from "@/domain/route";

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
  requestFor: (leg: RouteLeg) => TrackRequest | null
): RouteLeg => {
  const line = leg.track?.coordinates;
  if (line === undefined || crossesSquarely(line, network.lanes)) return leg;
  const request = leg.track?.source === "mesh" ? requestFor(leg) : null;
  const square = request && redrawSquarely(request, line, network);
  return square
    ? { ...trackedLeg(leg, square), laneCrossing: { square: true, extraNm: square.extraNm } }
    : { ...leg, laneCrossing: { square: false, extraNm: 0 } };
};

/**
 * Remembers each redrawn leg. `rememberTracks` returns one object per leg and
 * boat, so that object is the key.
 */
export const rememberLaneCrossings = (
  cross: (leg: RouteLeg, network: LaneNetwork, mastHeightFeet: number | undefined, draftFeet?: number) => RouteLeg
): typeof cross => {
  const byNetwork = new WeakMap<LaneNetwork, WeakMap<RouteLeg, RouteLeg>>();
  return (leg, network, mastHeightFeet, draftFeet) => {
    const known = byNetwork.get(network) ?? new WeakMap<RouteLeg, RouteLeg>();
    byNetwork.set(network, known);
    const crossed = known.get(leg) ?? cross(leg, network, mastHeightFeet, draftFeet);
    known.set(leg, crossed);
    return crossed;
  };
};

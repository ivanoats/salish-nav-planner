import {
  missesPassage,
  returnsUnderSpan,
  searchTrack,
  spansBlocking,
  spansOnLeg,
  type LegToTrack,
} from "@/application/find-leg-track";
import { projectOntoPolyline } from "@/domain/geo";
import { meshPathCoordinates, reviewedPathCoordinates, type MeshGraph } from "@/domain/mesh-route";
import type { Coordinates, Location, Waypoint } from "@/domain/location";
import {
  blocksPassage,
  hasReviewedCrossing,
  spansOnTrack,
  type Obstruction,
} from "@/domain/obstruction";
import type { TidalPass } from "@/domain/pass";
import { isNamedPass, NAMED_PASS_MAX_OFFSET_NM } from "@/domain/pass-transit";
import { isIllaheeViaAgate, type PlannedRoute, type RouteLeg } from "@/domain/route";
import { buildDisplayedRouteLineCoordinates, type LonLat } from "@/domain/route-line";
import { normalizeName } from "@/domain/slug";
import { strayFromSwinomishChannel } from "@/domain/swinomish-channel";
import { buildCoordinateIndex, resolveViaCoordinatesWith } from "@/domain/via-resolution";

const asPoints = (line: readonly LonLat[]) => line.map(([lon, lat]) => ({ lon, lat }));

const buildCorridorLookup = (waypoints: readonly Waypoint[]) => {
  const byName = new Map<string, readonly Coordinates[]>();
  for (const waypoint of waypoints) {
    if (waypoint.corridor === undefined || waypoint.corridor.length === 0) continue;
    byName.set(normalizeName(waypoint.name), waypoint.corridor);
    for (const alias of waypoint.aliases ?? []) {
      byName.set(normalizeName(alias), waypoint.corridor);
    }
  }
  return byName;
};

// These straight connectors cross land. With a stale or absent mesh
// leave the track empty, including while the network is loading.
const needsMesh = (leg: RouteLeg): boolean =>
  isIllaheeViaAgate(leg) ||
  (leg.from === "french_creek" && leg.to === "malibu") ||
  (leg.from === "malibu" && leg.to === "french_creek");

const onMesh = (
  leg: RouteLeg,
  coordinates: readonly LonLat[],
  spans: readonly Obstruction[]
): RouteLeg => ({
  ...leg,
  obstructionIds: spans.map(({ id }) => id),
  track: { source: "mesh", coordinates },
});

/** The spans passed, if the line keeps to the leg's named passages and its own spans. */
const spansIfAgreed = (
  request: LegToTrack,
  coordinates: readonly LonLat[]
): readonly Obstruction[] | null => {
  const line = asPoints(coordinates);
  const onTrack = spansOnTrack(request.spans, request.leg, line);
  const onLeg = spansOnLeg(request.leg, request.spans);
  const sameSpans = onTrack.length === onLeg.length && onTrack.every((span) => onLeg.includes(span));
  return sameSpans && !missesPassage(request, line) && !returnsUnderSpan(line, onTrack) ? onTrack : null;
};

const trackOnMesh = (request: LegToTrack, mesh: MeshGraph, approximate: RouteLeg): RouteLeg => {
  const { leg, from, to, spans } = request;
  // A stale raster edge can pass near the bridge while crossing land.
  // Only the reviewed line may satisfy a chart-confirmed crossing.
  const requiresReview = spans.some((span) => hasReviewedCrossing(span, leg));
  const direct = requiresReview
    ? reviewedPathCoordinates(mesh, from, to)
    : meshPathCoordinates(mesh, from, to);
  if (direct && !strayFromSwinomishChannel(leg, direct)) {
    const agreed = spansIfAgreed(request, direct);
    if (agreed) return onMesh(leg, direct, agreed);
  }
  if (requiresReview || !direct) return approximate;

  const found = searchTrack(request, mesh);
  if (found) return onMesh(leg, found.coordinates, found.spans);
  const blockedBy = spansBlocking(request, mesh);
  return blockedBy.length > 0 ? { ...approximate, blockedBy } : approximate;
};

/** Finds the positions of every passage a leg names. A track must pass them all. */
export const buildPassageLookup = (
  locationsBySlug: ReadonlyMap<string, Location>,
  waypoints: readonly Waypoint[],
  passes: readonly TidalPass[]
) => {
  const index = buildCoordinateIndex([...locationsBySlug.values()], waypoints);
  const corridorsByName = buildCorridorLookup(waypoints);
  return (leg: RouteLeg): LegToTrack["passages"] => {
    const fallbackLine = asPoints(buildDisplayedRouteLineCoordinates(
      { legs: [leg], totalNm: leg.nm, totalHrMin: leg.hrMin }, locationsBySlug, waypoints
    ));
    const viaPoints = leg.via.map((name) =>
      corridorsByName.get(normalizeName(name)) ?? resolveViaCoordinatesWith([name], index)
    );
    const namedPasses = passes.filter((pass) =>
      isNamedPass(pass, leg.via) &&
      (projectOntoPolyline(pass, fallbackLine)?.offsetNm ?? Infinity) <= NAMED_PASS_MAX_OFFSET_NM
    );
    return [...viaPoints, ...namedPasses.map((pass) => [pass])];
  };
};

/**
 * A mesh line may refine a graph leg if it agrees with the selected
 * passages and known spans. The published distance stays on the leg.
 *
 * When the shortest line disagrees, search for one that does. The result
 * then lists the spans its track passes, which replaces the graph's guess.
 */
export const resolveRouteTrack = (
  route: PlannedRoute,
  locationsBySlug: ReadonlyMap<string, Location>,
  waypoints: readonly Waypoint[],
  passes: readonly TidalPass[],
  obstructions: readonly Obstruction[],
  mesh: MeshGraph | null,
  mastHeightFeet?: number
): PlannedRoute => {
  const passagesOf = buildPassageLookup(locationsBySlug, waypoints, passes);
  const tooLow = mastHeightFeet === undefined
    ? []
    : obstructions.filter((span) => blocksPassage(span, mastHeightFeet));

  return {
    ...route,
    legs: route.legs.map((leg) => {
      const from = locationsBySlug.get(leg.from);
      const to = locationsBySlug.get(leg.to);
      const fallback = buildDisplayedRouteLineCoordinates(
        { legs: [leg], totalNm: leg.nm, totalHrMin: leg.hrMin }, locationsBySlug, waypoints
      );
      const approximate: RouteLeg = {
        ...leg, track: { source: "approximate", coordinates: needsMesh(leg) ? [] : fallback },
      };
      if (mesh === null || from === undefined || to === undefined) return approximate;

      return trackOnMesh({ leg, from, to, passages: passagesOf(leg), spans: obstructions, tooLow }, mesh, approximate);
    }),
  };
};

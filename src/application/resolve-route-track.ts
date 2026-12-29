import { projectOntoPolyline } from "@/domain/geo";
import { meshPathCoordinates, reviewedPathCoordinates, type MeshGraph } from "@/domain/mesh-route";
import type { Coordinates, Location, Waypoint } from "@/domain/location";
import { bypassesAdjacentSpan, hasReviewedCrossing, type Obstruction } from "@/domain/obstruction";
import type { TidalPass } from "@/domain/pass";
import { isNamedPass, NAMED_PASS_MAX_OFFSET_NM } from "@/domain/pass-transit";
import { isIllaheeViaAgate, type PlannedRoute } from "@/domain/route";
import { buildDisplayedRouteLineCoordinates, type LonLat } from "@/domain/route-line";
import { normalizeName } from "@/domain/slug";
import { strayFromSwinomishChannel } from "@/domain/swinomish-channel";
import { buildCoordinateIndex, resolveViaCoordinatesWith } from "@/domain/via-resolution";

const NAMED_TRACK_OFFSET_NM = 1;
const BRIDGE_TRACK_OFFSET_NM = 0.25;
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

/**
 * A mesh line may refine a graph leg if it agrees with the selected
 * passages and known spans. The published distance stays on the leg.
 */
export const resolveRouteTrack = (
  route: PlannedRoute,
  locationsBySlug: ReadonlyMap<string, Location>,
  waypoints: readonly Waypoint[],
  passes: readonly TidalPass[],
  obstructions: readonly Obstruction[],
  mesh: MeshGraph | null
): PlannedRoute => {
  const index = buildCoordinateIndex([...locationsBySlug.values()], waypoints);
  const corridorsByName = buildCorridorLookup(waypoints);

  return {
    ...route,
    legs: route.legs.map((leg) => {
      const from = locationsBySlug.get(leg.from);
      const to = locationsBySlug.get(leg.to);
      const fallback = buildDisplayedRouteLineCoordinates(
        { legs: [leg], totalNm: leg.nm, totalHrMin: leg.hrMin }, locationsBySlug, waypoints
      );
      // These straight connectors cross land. With a stale or absent mesh
      // leave the track empty, including while the network is loading.
      const needsMesh = isIllaheeViaAgate(leg) ||
        (leg.from === "french_creek" && leg.to === "malibu") ||
        (leg.from === "malibu" && leg.to === "french_creek");
      const approximate = {
        ...leg, track: { source: "approximate" as const, coordinates: needsMesh ? [] : fallback },
      };
      if (mesh === null || from === undefined || to === undefined) return approximate;

      // A stale raster edge can pass near the bridge while crossing land.
      // Only the reviewed line may satisfy a chart-confirmed crossing.
      const requiresReview = obstructions.some((span) => hasReviewedCrossing(span, leg));
      const coordinates = requiresReview
        ? reviewedPathCoordinates(mesh, from, to)
        : meshPathCoordinates(mesh, from, to);
      if (!coordinates || strayFromSwinomishChannel(leg, coordinates)) return approximate;

      const line = asPoints(coordinates);
      const fallbackLine = asPoints(fallback);
      const viaPoints = leg.via.flatMap((name) =>
        corridorsByName.get(normalizeName(name)) ?? resolveViaCoordinatesWith([name], index)
      );
      const namedPasses = passes.filter((pass) =>
        isNamedPass(pass, leg.via) &&
        (projectOntoPolyline(pass, fallbackLine)?.offsetNm ?? Infinity) <= NAMED_PASS_MAX_OFFSET_NM
      );
      const missesPassage = [...viaPoints, ...namedPasses].some((point) =>
        (projectOntoPolyline(point, line)?.offsetNm ?? Infinity) > NAMED_TRACK_OFFSET_NM
      );
      const changesSpans = obstructions.some((span) => {
        const onTrack = !bypassesAdjacentSpan(span, leg, obstructions) &&
          (projectOntoPolyline(span, line)?.offsetNm ?? Infinity) <= BRIDGE_TRACK_OFFSET_NM;
        return onTrack !== (leg.obstructionIds?.includes(span.id) ?? false);
      });

      return missesPassage || changesSpans ? approximate : { ...leg, track: { source: "mesh", coordinates } };
    }),
  };
};

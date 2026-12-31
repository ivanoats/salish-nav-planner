import { InMemoryLocationRepository } from "@/adapters/outbound/in-memory-location-repository";
import {
  buildDayConditions,
  passTransitsForTrip,
  type DayConditions,
  type DayPassTransits,
} from "@/application/day-conditions";
import { crossLanesSquarely, rememberLaneCrossings } from "@/application/cross-lanes";
import { requestForLeg } from "@/application/leg-request";
import { candidatesForDay, type PlanTripInput } from "@/application/plan-trip";
import { planTrackedTrip } from "@/application/plan-tracked-trip";
import { rememberTracks } from "@/application/remember-tracks";
import { buildPassageLookup, resolveRouteTrack } from "@/application/resolve-route-track";
import {
  buildRouteGraph,
  findRoute,
  type RouteGraph,
} from "@/application/route-graph";
import type { LocationRepository } from "@/application/ports/location-repository";
import type { IsoDate } from "@/domain/calendar";
import type { Location, Waypoint } from "@/domain/location";
import type { LaneNetwork, MeshGraph } from "@ivanoats/water-routing";
import type { Obstruction } from "@/domain/obstruction";
import type { TidalPass } from "@/domain/pass";
import type { PlannedRoute, RouteEdge } from "@/domain/route";
import type { CurrentEvent } from "@/domain/tidal";
import type { TripDay } from "@/domain/trip";
import type { WindField } from "@/domain/wind-field";
import type { WindZone } from "@/domain/wind-zone";

export type TripRequest = Omit<PlanTripInput, "graph">;

/** What both conditions calls need to place a plan in time and space. */
export interface TripScheduleRequest {
  readonly tripDays: readonly TripDay[];
  readonly startDate: IsoDate;
  readonly departureMinutes: number;
  readonly speedKnots: number;
}

export interface Composition {
  readonly locationRepository: LocationRepository;
  readonly waypoints: readonly Waypoint[];
  readonly passes: readonly TidalPass[];
  readonly windZones: readonly WindZone[];
  readonly obstructions: readonly Obstruction[];
  /** Bridges on a planned leg, resolved from the ids it carries. */
  obstructionsFor(ids: readonly string[]): Obstruction[];
  planRoute(fromSlug: string, toSlug: string): PlannedRoute | null;
  /**
   * Given a lane network, tracks cross shipping lanes at right angles. That
   * changes only the drawn lines, never the stops or published distances.
   */
  planTrip(input: TripRequest, mesh?: MeshGraph | null, laneNetwork?: LaneNetwork | null): TripDay[];
  /**
   * The next stop to offer for a day after its current one, wrapping round.
   * Skips stops whose only water runs under a span the mast does not clear, or
   * is too shallow,
   * which shows up only once a leg is put on the water.
   */
  nextDestination(input: TripRequest, dayNumber: number, mesh?: MeshGraph | null): string | null;
  /** Which passes a plan crosses — ask this before fetching predictions. */
  passTransits(request: TripScheduleRequest): DayPassTransits[];
  dayConditions(
    request: TripScheduleRequest,
    windField: WindField,
    currentsByPassId: ReadonlyMap<string, readonly CurrentEvent[]>
  ): DayConditions[];
}

export interface CompositionDataset {
  readonly locations: readonly Location[];
  readonly edges: readonly RouteEdge[];
  readonly waypoints: readonly Waypoint[];
  readonly passes: readonly TidalPass[];
  readonly windZones: readonly WindZone[];
  readonly obstructions: readonly Obstruction[];
}

/**
 * Pure factory — no globals, no fs access, no network. Client components
 * build this once from the dataset a server component read via
 * `loadDataset()`. Live wind and current data arrive separately, as
 * arguments to `dayConditions`, so this stays synchronous and testable.
 */
export const createComposition = ({
  locations,
  edges,
  waypoints,
  passes,
  windZones,
  obstructions,
}: CompositionDataset): Composition => {
  const locationRepository = new InMemoryLocationRepository(locations);
  // Bridge geometry is measured once here, not per plan: the result is a
  // clearance number on each hop, so changing the mast height re-filters
  // the graph instead of re-measuring it.
  const graph: RouteGraph = buildRouteGraph(edges, { locations, waypoints, obstructions });
  const locationsBySlug = new Map(locations.map((location) => [location.slug, location] as const));

  const resolve = rememberTracks((route, mesh, mastHeightFeet, draftFeet) => resolveRouteTrack(
    route, locationsBySlug, waypoints, passes, obstructions, mesh, mastHeightFeet, draftFeet
  ));
  const passagesOf = buildPassageLookup(locationsBySlug, waypoints, passes);
  const crossLanes = rememberLaneCrossings((leg, network, mastHeightFeet, draftFeet) =>
    crossLanesSquarely(leg, network, (candidate) => {
      const from = locationsBySlug.get(candidate.from);
      const to = locationsBySlug.get(candidate.to);
      return from && to
        ? requestForLeg({
            leg: candidate, from, to, passages: passagesOf(candidate), obstructions, mastHeightFeet, draftFeet,
          })
        : null;
    }));
  const trackedTrip = (input: TripRequest, mesh: MeshGraph | null) =>
    planTrackedTrip({ ...input, graph }, (route) => resolve(route, mesh, input.mastHeightFeet, input.draftFeet));

  const scheduleInput = ({
    tripDays,
    startDate,
    departureMinutes,
    speedKnots,
  }: TripScheduleRequest) => ({
    tripDays,
    startDate,
    departureMinutes,
    speedKnots,
    locationsBySlug,
    waypoints,
    passes,
  });

  const reaches = (input: TripRequest, dayNumber: number, slug: string, mesh: MeshGraph | null) => {
    // Pins on later days go when this one changes.
    const earlier = [...input.overrides].filter(([day]) => day < dayNumber);
    const overrides = new Map([...earlier, [dayNumber, slug] as const]);
    const day = trackedTrip({ ...input, overrides }, mesh).days.find((d) => d.dayNumber === dayNumber);
    return day?.toSlug === slug && day.route !== null;
  };

  return {
    locationRepository,
    waypoints,
    passes,
    windZones,
    obstructions,
    obstructionsFor: (ids) =>
      ids
        .map((id) => graph.obstructionsById.get(id))
        .filter((o): o is Obstruction => o !== undefined),
    planRoute: (fromSlug, toSlug) => findRoute(graph, fromSlug, toSlug),
    planTrip: (input, mesh = null, laneNetwork = null) => {
      const { days } = trackedTrip(input, mesh);
      if (laneNetwork === null) return days;
      return days.map((day) => day.route === null ? day : {
        ...day,
        route: {
          ...day.route,
          legs: day.route.legs.map((leg) => crossLanes(leg, laneNetwork, input.mastHeightFeet, input.draftFeet)),
        },
      });
    },
    nextDestination: (input, dayNumber, mesh = null) => {
      const { days, graph: reachable } = trackedTrip(input, mesh);
      const current = days.find((day) => day.dayNumber === dayNumber)?.toSlug;
      const slugs = candidatesForDay({ ...input, graph: reachable }, dayNumber).map(({ slug }) => slug);
      const at = slugs.indexOf(current ?? "");
      return [...slugs.slice(at + 1), ...slugs.slice(0, at + 1)]
        .find((slug) => reaches(input, dayNumber, slug, mesh)) ?? null;
    },
    passTransits: (request) => passTransitsForTrip(scheduleInput(request)),
    dayConditions: (request, windField, currentsByPassId) =>
      buildDayConditions({ ...scheduleInput(request), windField, currentsByPassId }),
  };
};

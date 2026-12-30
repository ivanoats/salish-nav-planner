import { planTrip, type PlanTripInput } from "./plan-trip";
import { withoutLegs, type RouteGraph } from "./route-graph";
import type { PlannedRoute } from "@/domain/route";
import type { TripDay } from "@/domain/trip";

export interface TrackedTrip {
  readonly days: TripDay[];
  /** The graph without the hops this boat turned out not to fit. */
  readonly graph: RouteGraph;
}

/**
 * Plans a trip and puts it on the water, repeating the plan without any
 * hop whose track has no way round a span the mast does not clear, or round
 * water too shallow for the keel.
 *
 * The graph infers spans from straight lines, so it can miss one the water
 * route cannot avoid. Dropping the hop here keeps the chosen stops, the
 * listed bridges and the drawn track in agreement. Each round removes at
 * least one hop, so this ends.
 */
export const planTrackedTrip = (
  input: PlanTripInput,
  resolve: (route: PlannedRoute) => PlannedRoute
): TrackedTrip => {
  let { graph } = input;
  for (;;) {
    const days = planTrip({ ...input, graph }).map((day) => ({
      ...day,
      route: day.route === null ? null : resolve(day.route),
    }));
    const blocked = days.flatMap((day) => day.route?.legs ?? [])
      .filter((leg) => leg.blockedBy !== undefined);
    if (blocked.length === 0) return { days, graph };
    graph = withoutLegs(graph, blocked);
  }
};

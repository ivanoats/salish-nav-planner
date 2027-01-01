import type { DayConditions } from "./day-conditions";
import { clearanceVerdict, crossingNote, type Obstruction } from "@/domain/obstruction";
import { isTransitConcerning } from "@/domain/tidal";
import type { TripDay } from "@/domain/trip";
import { windSeverity } from "@/domain/wind";

export interface TripWarnings {
  readonly shallow: number;
  readonly bridges: number;
  readonly currents: number;
  readonly wind: number;
  /** Anything else the itinerary warns about on a leg. */
  readonly route: number;
}

interface TripWarningsInput {
  readonly tripDays: readonly TripDay[];
  readonly dayConditions: readonly DayConditions[];
  readonly mastHeightFeet: number;
  readonly obstructionsFor: (ids: readonly string[]) => readonly Obstruction[];
}

/**
 * Counts the warnings that the itinerary spells out, by kind.
 *
 * A fresh breeze is colored in the itinerary but not counted. Counting starts
 * at a small craft advisory, or most summer afternoons would carry a warning.
 */
export const countTripWarnings = ({
  tripDays,
  dayConditions,
  mastHeightFeet,
  obstructionsFor,
}: TripWarningsInput): TripWarnings => {
  const legs = tripDays.flatMap((day) => day.route?.legs ?? []);
  const plannedDays = new Set(tripDays.filter((day) => day.route !== null).map((day) => day.dayNumber));
  const conditions = dayConditions.filter((day) => plannedDays.has(day.dayNumber));

  return {
    shallow: legs.filter((leg) => (leg.shallows ?? []).length > 0).length,
    bridges: legs.flatMap((leg) =>
      obstructionsFor(leg.obstructionIds ?? []).filter((span) =>
        clearanceVerdict(span, mastHeightFeet) !== "clears" || crossingNote(span, leg) !== undefined
      )
    ).length,
    currents: conditions.flatMap((day) => day.passes).filter(({ transit, advice }) =>
      transit.pass.id === "deception-pass" ||
      transit.timingPoint !== undefined ||
      (advice !== null && isTransitConcerning(advice.verdict))
    ).length,
    wind: conditions.filter(({ wind }) =>
      wind !== null && ["strong", "gale"].includes(windSeverity(wind))
    ).length,
    route: legs.reduce((count, leg) =>
      count +
      Number(leg.track?.source === "approximate") +
      Number(leg.from === "victoria" || leg.to === "victoria") +
      Number(leg.laneCrossing?.square === false), 0),
  };
};

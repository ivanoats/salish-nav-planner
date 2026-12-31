"use client";

import { css } from "styled-system/css";
import type { DayConditions } from "@/application/day-conditions";
import { countTripWarnings, type TripWarnings } from "@/application/trip-warnings";
import { formatDayLabel } from "@/domain/calendar";
import { formatClockWithDay } from "@/domain/clock";
import { nmToHrMin } from "@/domain/hr-min";
import type { Obstruction } from "@/domain/obstruction";
import type { TripDay } from "@/domain/trip";

interface TripResultProps {
  readonly tripDays: readonly TripDay[];
  readonly totalNm: number;
  readonly speedKnots: number;
  readonly departureMinutes: number;
  readonly mastHeightFeet: number;
  readonly dayConditions: readonly DayConditions[];
  /** Depths, bridges or currents are still on their way. */
  readonly checking: boolean;
  readonly obstructionsFor: (ids: readonly string[]) => Obstruction[];
}

const WARNING_LABEL: Record<keyof TripWarnings, string> = {
  shallow: "shallow water",
  bridges: "bridges",
  currents: "currents",
  wind: "wind",
  route: "route",
};

const warningText = (warnings: TripWarnings): string | null => {
  const kinds = (Object.keys(WARNING_LABEL) as (keyof TripWarnings)[]).filter((kind) => warnings[kind] > 0);
  const total = kinds.reduce((sum, kind) => sum + warnings[kind], 0);
  if (total === 0) return null;
  return `${total} ${total === 1 ? "warning" : "warnings"}: ${
    kinds.map((kind) => `${WARNING_LABEL[kind]} ${warnings[kind]}`).join(", ")
  }`;
};

/** The trip at a glance, beside the stops that produced it. */
export function TripResult({
  tripDays,
  totalNm,
  speedKnots,
  departureMinutes,
  mastHeightFeet,
  dayConditions,
  checking,
  obstructionsFor,
}: TripResultProps) {
  const planned = tripDays.filter((day) => day.route !== null);
  if (planned.length === 0) return null;

  const last = tripDays.at(-1);
  const lastDate = dayConditions.find((day) => day.dayNumber === last?.dayNumber)?.date;
  const arrival = last?.route
    ? formatClockWithDay(departureMinutes + (last.route.totalNm / speedKnots) * 60)
    : null;
  const arrivalDay = tripDays.length > 1 && lastDate !== undefined ? `${formatDayLabel(lastDate)}, ` : "";
  const warnings = checking
    ? null
    : warningText(countTripWarnings({ tripDays, dayConditions, mastHeightFeet, obstructionsFor }));

  return (
    <div role="group" aria-label="Trip result" className="trip-result">
      <p className={css({ fontWeight: "600" })}>
        {totalNm.toFixed(1)} nm · {nmToHrMin(totalNm, speedKnots)} underway
      </p>
      {arrival !== null ? (
        <p>
          Arrive about {arrivalDay}{arrival} at {speedKnots} kt
        </p>
      ) : (
        <p className={css({ color: "warning" })}>
          {planned.length} of {tripDays.length} days have a stop
        </p>
      )}
      {checking ? (
        <p className={css({ color: "ink.muted" })}>Checking depths, bridges and currents…</p>
      ) : null}
      {warnings !== null ? <p className={css({ color: "warning" })}>{warnings}</p> : null}
    </div>
  );
}

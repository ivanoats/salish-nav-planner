"use client";

import { css } from "styled-system/css";
import { PassTransitList } from "./pass-transit-list";
import { WindBadge } from "./wind-badge";
import { formatDayLabel } from "@/domain/calendar";
import { formatClock } from "@/domain/clock";
import { bearingDegrees } from "@ivanoats/water-routing";
import { nmToHrMin } from "@/domain/hr-min";
import { clearanceVerdict, crossingNote, type ClearanceVerdict, type Obstruction } from "@/domain/obstruction";
import { shallowsNote } from "@/domain/draft";
import type { DayConditions } from "@/application/day-conditions";
import { itineraryNameOf, type Location } from "@/domain/location";
import type { RouteLeg } from "@/domain/route";
import type { TripDay } from "@/domain/trip";

interface RouteSummaryPanelProps {
  readonly tripDays: readonly TripDay[];
  readonly totalNm: number;
  readonly speedKnots: number;
  readonly departureMinutes: number;
  readonly mastHeightFeet: number;
  readonly draftFeet: number;
  readonly locationsBySlug: ReadonlyMap<string, Location>;
  readonly dayConditions: readonly DayConditions[];
  readonly currentsLoading: boolean;
  readonly obstructionsFor: (ids: readonly string[]) => Obstruction[];
}

const clearanceText = ({ opens, openClearanceFeet }: Obstruction, verdict: ClearanceVerdict): string => {
  if (verdict === "clears") return " · clears";
  if (verdict === "opens") return " · opens on request — you do not fit under it closed";
  return opens ? ` · ${openClearanceFeet} ft open, you do not fit` : " · fixed span, you do not fit";
};

/**
 * Bridges on a leg. Anything the rig won't clear on its own is worth
 * saying out loud even though the planner already routed around fixed
 * spans — what's left is opening bridges, where the cost is a radio call
 * and a wait rather than a detour.
 */
function LegObstructions({
  leg,
  obstructions,
  mastHeightFeet,
}: {
  readonly leg: RouteLeg;
  readonly obstructions: readonly Obstruction[];
  readonly mastHeightFeet: number;
}) {
  if (obstructions.length === 0) return null;

  return (
    <div className={css({ display: "flex", flexDirection: "column", gap: "1" })}>
      {obstructions.map((obstruction) => {
        const verdict = clearanceVerdict(obstruction, mastHeightFeet);
        const note = crossingNote(obstruction, leg);
        return (
          <div
            key={obstruction.id}
            className={css({
              fontSize: "label", lineHeight: "label",
              color: verdict === "clears" ? "ink.muted" : "warning",
            })}
          >
            {obstruction.name} · {obstruction.clearanceFeet} ft
            {clearanceText(obstruction, verdict)}
            {note ? (
              <p className={css({ color: "warning", marginTop: "1" })}>{note}</p>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

/** Water on a leg that the chart does not promise is deep enough. */
function ShallowsNote({ leg, draftFeet }: { readonly leg: RouteLeg; readonly draftFeet: number }) {
  const note = shallowsNote(leg.shallows ?? [], draftFeet);
  return note === null ? null : (
    <p className={css({ fontSize: "label", lineHeight: "label", color: "warning" })}>{note}</p>
  );
}

/** What asking for right-angle crossings did to a leg that needed them. */
function LaneCrossingNote({ crossing }: { readonly crossing: NonNullable<RouteLeg["laneCrossing"]> }) {
  const { square, extraNm } = crossing;
  const miles = Math.abs(extraNm).toFixed(1);
  const change = extraNm > 0 ? "longer" : "shorter";
  return (
    <p className={css({ fontSize: "label", lineHeight: "label", color: square ? "ink.muted" : "warning" })}>
      {square
        ? "Track redrawn to keep out of shipping lanes except to cross at right angles."
        : "No right-angle crossing fits this leg. Its track still cuts shipping lanes at an angle."}
      {miles === "0.0"
        ? ""
        : ` It is ${miles} nm ${change} than the usual track, which the distance above does not include.`}
    </p>
  );
}

const nameOf = (locationsBySlug: ReadonlyMap<string, Location>, slug: string) =>
  itineraryNameOf(locationsBySlug, slug) ?? slug;

const statLabel = css({ fontSize: "label", lineHeight: "label", color: "ink.muted" });
const statValue = css({ fontSize: "displaySm", lineHeight: "displaySm", fontWeight: "600" });

/** Straight-line course for the day, for naming the point of sail. */
const courseFor = (
  day: TripDay,
  locationsBySlug: ReadonlyMap<string, Location>
): number | undefined => {
  const from = locationsBySlug.get(day.fromSlug);
  const to = day.toSlug === null ? undefined : locationsBySlug.get(day.toSlug);
  if (from === undefined || to === undefined) return undefined;
  return bearingDegrees(from, to);
};

export function RouteSummaryPanel({
  tripDays,
  totalNm,
  speedKnots,
  departureMinutes,
  mastHeightFeet,
  draftFeet,
  locationsBySlug,
  dayConditions,
  currentsLoading,
  obstructionsFor,
}: RouteSummaryPanelProps) {
  const plannedDays = tripDays.filter((day) => day.route !== null);
  if (plannedDays.length === 0) return null;

  const conditionsByDay = new Map(dayConditions.map((day) => [day.dayNumber, day] as const));

  return (
    <div className={css({ display: "flex", flexDirection: "column", gap: "3" })}>
      <div className={css({ display: "flex", gap: "4" })}>
        <div>
          <div className={statLabel}>Total</div>
          <div className={statValue}>{totalNm.toFixed(1)} nm</div>
        </div>
        <div>
          <div className={statLabel}>Underway @ {speedKnots}kt</div>
          <div className={statValue}>{nmToHrMin(totalNm, speedKnots)}</div>
        </div>
        <div>
          <div className={statLabel}>Days</div>
          <div className={statValue}>{plannedDays.length}</div>
        </div>
      </div>

      <ol className={css({ display: "flex", flexDirection: "column", gap: "3" })}>
        {plannedDays.map((day) => {
          const dayNm = day.route?.totalNm ?? 0;
          const conditions = conditionsByDay.get(day.dayNumber);

          return (
            <li
              key={day.dayNumber}
              className={css({
                borderLeftWidth: "2px",
                borderColor: "accent",
                paddingLeft: "3",
              })}
            >
              <div className={css({ fontSize: "label", lineHeight: "label", color: "ink.muted", fontWeight: "600" })}>
                Day {day.dayNumber}
                {conditions === undefined ? "" : ` · ${formatDayLabel(conditions.date)}`} ·{" "}
                {dayNm.toFixed(1)} nm · {nmToHrMin(dayNm, speedKnots)}
              </div>
              <div className={css({ fontSize: "label", lineHeight: "label", color: "ink.muted" })}>
                depart {formatClock(departureMinutes)}
              </div>

              {conditions?.wind != null ? (
                <div className={css({ marginTop: "1" })}>
                  <WindBadge
                    wind={conditions.wind}
                    courseDegrees={courseFor(day, locationsBySlug)}
                  />
                </div>
              ) : null}

              {(day.route?.legs ?? []).map((leg, i) => (
                <div key={`${leg.from}-${leg.to}-${i}`} className={css({ marginTop: "1" })}>
                  <div className={css({ fontSize: "bodySm", lineHeight: "bodySm", fontWeight: "500" })}>
                    {nameOf(locationsBySlug, leg.from)} → {nameOf(locationsBySlug, leg.to)}
                  </div>
                  <div className={css({ fontSize: "bodySm", lineHeight: "bodySm", color: "ink.muted" })}>
                    {leg.nm.toFixed(1)} nm · {nmToHrMin(leg.nm, speedKnots)}
                    {leg.via.length > 0 ? ` · via ${leg.via.join(", ")}` : ""}
                  </div>
                  {leg.track?.source === "approximate" ? (
                    <p className={css({ fontSize: "label", lineHeight: "label", color: "warning" })}>
                      Approximate track. Dashed lines may cross land. Pass timing is approximate.
                    </p>
                  ) : null}
                  {leg.from === "victoria" || leg.to === "victoria" ? (
                    <p className={css({ fontSize: "label", lineHeight: "label", color: "warning" })}>
                      Victoria harbour transit is excluded. Check depths, hazards and traffic lanes on current Canadian charts.
                    </p>
                  ) : null}
                  {leg.laneCrossing ? <LaneCrossingNote crossing={leg.laneCrossing} /> : null}
                  <ShallowsNote leg={leg} draftFeet={draftFeet} />
                  <LegObstructions
                    leg={leg}
                    obstructions={obstructionsFor(leg.obstructionIds ?? [])}
                    mastHeightFeet={mastHeightFeet}
                  />
                </div>
              ))}

              <PassTransitList passes={conditions?.passes ?? []} loading={currentsLoading} />
            </li>
          );
        })}
      </ol>

      <p className={css({ fontSize: "label", lineHeight: "label", color: "ink.muted" })}>
        <a
          href="https://nvs.nanoos.org/Boaters"
          target="_blank"
          rel="noopener noreferrer"
          
        >
          Regional surface-current forecast on NANOOS Boaters (opens in a new tab)
        </a>
        <br />
        In Layers, choose Forecast Arrows → Currents (Surface) and check the map time.
        If no overlay appears, use Select Closest Data Point and check its timestamp.
      </p>
    </div>
  );
}

"use client";

import { css, cx } from "styled-system/css";
import { button } from "styled-system/recipes";
import { LocationPicker } from "./location-picker";
import { WindSummary } from "./wind-badge";
import { formatDayLabel } from "@/domain/calendar";
import { nmToHrMin } from "@/domain/hr-min";
import { isTransitConcerning } from "@/domain/tidal";
import type { DayConditions } from "@/application/day-conditions";
import { itineraryNameOf, type Location } from "@/domain/location";
import type { TripDay } from "@/domain/trip";

interface DayItineraryProps {
  readonly tripDays: readonly TripDay[];
  readonly locations: readonly Location[];
  readonly locationsBySlug: ReadonlyMap<string, Location>;
  readonly dayConditions: readonly DayConditions[];
  readonly minNm: number;
  readonly maxNm: number;
  readonly speedKnots: number;
  readonly onPin: (dayNumber: number, slug: string) => void;
  readonly onClearPin: (dayNumber: number) => void;
  readonly onCycle: (dayNumber: number) => void;
  readonly isPinned: (dayNumber: number) => boolean;
}

const nameOf = (locationsBySlug: ReadonlyMap<string, Location>, slug: string) =>
  itineraryNameOf(locationsBySlug, slug) ?? slug;

const smallButton = cx(
  button({ variant: "secondary" }),
  css({ fontSize: "label", lineHeight: "label", paddingInline: "3" })
);

/**
 * The passes on this day that would be met against a foul or dangerous
 * current — worth surfacing up here, since the fix is usually to pick a
 * different stop rather than to sail it anyway.
 */
const concerningPassNames = (conditions: DayConditions | undefined): readonly string[] =>
  (conditions?.passes ?? [])
    .filter(({ advice }) => advice !== null && isTransitConcerning(advice.verdict))
    .map(({ transit }) => transit.pass.name);

export function DayItinerary({
  tripDays,
  locations,
  locationsBySlug,
  dayConditions,
  minNm,
  maxNm,
  speedKnots,
  onPin,
  onClearPin,
  onCycle,
  isPinned,
}: DayItineraryProps) {
  // Day 1's destination is chosen in the main picker above, so this
  // panel only covers the auto-planned tail of the trip.
  const laterDays = tripDays.filter((day) => day.dayNumber > 1);
  if (laterDays.length === 0) return null;

  const conditionsByDay = new Map(dayConditions.map((day) => [day.dayNumber, day] as const));

  return (
    <div className={css({ display: "flex", flexDirection: "column", gap: "3" })}>
      {laterDays.map((day) => {
        const nm = day.route?.totalNm ?? null;
        const outOfRange = nm !== null && (nm < minNm || nm > maxNm);
        const conditions = conditionsByDay.get(day.dayNumber);
        const concerning = concerningPassNames(conditions);

        return (
          <div
            key={day.dayNumber}
            className={css({
              display: "flex",
              flexDirection: "column",
              gap: "2",
              borderTopWidth: "1px",
              borderColor: "border",
              paddingTop: "3",
            })}
          >
            <div
              className={css({
                display: "flex",
                alignItems: "baseline",
                justifyContent: "space-between",
                gap: "2",
              })}
            >
              <span className={css({ fontSize: "bodySm", lineHeight: "bodySm", fontWeight: "600" })}>
                Day {day.dayNumber}
                {conditions === undefined ? null : (
                  <span
                    className={css({ fontWeight: "400", color: "ink.muted", fontSize: "label", lineHeight: "label" })}
                  >
                    {" "}
                    {formatDayLabel(conditions.date)}
                  </span>
                )}
              </span>
              <span className={css({ fontSize: "label", lineHeight: "label", color: "ink.muted" })}>
                from {nameOf(locationsBySlug, day.fromSlug)}
              </span>
            </div>

            {conditions?.wind != null ? <WindSummary wind={conditions.wind} /> : null}

            {concerning.length > 0 ? (
              <div className={css({ fontSize: "label", lineHeight: "label", color: "warning" })}>
                Current warning at {concerning.join(", ")}. See the timings below.
              </div>
            ) : null}

            {day.toSlug === null ? (
              <p className={css({ fontSize: "bodySm", lineHeight: "bodySm", color: "ink.muted" })}>
                No stops between {minNm.toFixed(0)} and {maxNm.toFixed(0)} nm from here. Widen
                the daily range, adjust your speed or pin a stop.
              </p>
            ) : (
              <div
                className={css({
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "2",
                })}
              >
                <div>
                  <div className={css({ fontSize: "bodySm", lineHeight: "bodySm", fontWeight: "500" })}>
                    {nameOf(locationsBySlug, day.toSlug)}
                  </div>
                  <div
                    className={css({
                      fontSize: "label", lineHeight: "label",
                      color: outOfRange ? "critical" : "ink.muted",
                    })}
                  >
                    {nm !== null
                      ? `${nm.toFixed(1)} nm · ${nmToHrMin(nm, speedKnots)}`
                      : "no route"}
                    {outOfRange ? " · outside day range" : ""}
                    {day.source === "endpoint" && day.route !== null ? " · trip ends here" : ""}
                    {isPinned(day.dayNumber) ? " · pinned" : ""}
                  </div>
                </div>
                {day.source === "endpoint" ? null : (
                  <div className={css({ display: "flex", gap: "1", flexShrink: 0 })}>
                    <button
                      type="button"
                      className={smallButton}
                      onClick={() => onCycle(day.dayNumber)}
                      title="Try the next-best stop for this day"
                    >
                      Next
                    </button>
                    {isPinned(day.dayNumber) ? (
                      <button
                        type="button"
                        className={smallButton}
                        onClick={() => onClearPin(day.dayNumber)}
                        title="Go back to an auto-picked stop"
                      >
                        Auto
                      </button>
                    ) : null}
                  </div>
                )}
              </div>
            )}

            {day.source === "endpoint" ? null : (
              <LocationPicker
                label={`Pin a different Day ${day.dayNumber} stop`}
                locations={locations}
                value={isPinned(day.dayNumber) ? day.toSlug : null}
                onChange={(slug) =>
                  slug === null ? onClearPin(day.dayNumber) : onPin(day.dayNumber, slug)
                }
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

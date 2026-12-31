"use client";

import { css, cx } from "styled-system/css";
import { button, fieldInput } from "styled-system/recipes";
import { useNumberInput } from "./use-number-input";
import { formatClock, parseClock } from "@/domain/clock";
import { isIsoDate, type IsoDate } from "@/domain/calendar";
import {
  AIR_DRAFT_MARGIN_FEET,
  airDraftFor,
  MAX_MAST_HEIGHT_FEET,
  MIN_MAST_HEIGHT_FEET,
} from "@/domain/obstruction";
import { depthFor, MAX_DRAFT_FEET, MIN_DRAFT_FEET, UNDER_KEEL_MARGIN_FEET } from "@/domain/draft";
import {
  MAX_DAY_HOURS,
  MAX_SPEED_KNOTS,
  MAX_TRIP_DAYS,
  MIN_DAY_HOURS,
  MIN_SPEED_KNOTS,
  MIN_TRIP_DAYS,
} from "@/domain/trip";
import type { FetchStatus } from "@/components/use-conditions";

interface TripControlsProps {
  readonly days: number;
  readonly minHours: number;
  readonly maxHours: number;
  /** Derived from the hour window and speed; shown, not edited. */
  readonly minNm: number;
  readonly maxNm: number;
  readonly speedKnots: number;
  readonly roundTrip: boolean;
  readonly startDate: IsoDate;
  readonly departureMinutes: number;
  readonly mastHeightFeet: number;
  readonly draftFeet: number;
  readonly windAware: boolean;
  readonly hasWind: boolean;
  readonly windStatus: FetchStatus;
  readonly squareLanes: boolean;
  readonly lanesStatus: FetchStatus;
  readonly onDaysChange: (days: number) => void;
  readonly onMinHoursChange: (hours: number) => void;
  readonly onMaxHoursChange: (hours: number) => void;
  readonly onSpeedChange: (knots: number) => void;
  readonly onRoundTripChange: (roundTrip: boolean) => void;
  readonly onStartDateChange: (date: IsoDate) => void;
  readonly onDepartureChange: (minutes: number) => void;
  readonly onMastHeightChange: (feet: number) => void;
  readonly onDraftChange: (feet: number) => void;
  readonly onWindAwareChange: (windAware: boolean) => void;
  readonly onSquareLanesChange: (squareLanes: boolean) => void;
}

const fieldLabel = css({
  fontSize: "bodySm", lineHeight: "bodySm",
  fontWeight: "500",
  color: "ink.muted",
});

// Leave room for the native date and time controls on narrow screens.
const numberInput = cx(
  fieldInput(),
  css({ fontSize: "bodySm", lineHeight: "bodySm", paddingInline: "2" })
);

const checkboxRow = css({
  display: "flex",
  alignItems: "center",
  gap: "2",
  fontSize: "bodySm", lineHeight: "bodySm",
  cursor: "pointer",
});

/** What the wind toggle can honestly claim at the moment. */
const windStatusNote = (
  windAware: boolean,
  hasWind: boolean,
  status: FetchStatus
): string | null => {
  if (status === "loading") return "Fetching forecast…";
  if (status === "error") return "Forecast unavailable — planning on distance alone.";
  if (!hasWind) return "No forecast for these dates — planning on distance alone.";
  if (!windAware) return "Forecast shown, but not used to pick stops.";
  return null;
};

const lanesNote = (status: FetchStatus): string => {
  if (status === "loading") return "Loading charted lanes…";
  if (status === "error") return "Lane data unavailable. Tracks may cross lanes at any angle.";
  return "Redraws tracks to stay beside charted traffic lanes until they cross. " +
    "Distances and times stay as published.";
};

export function TripControls({
  days,
  minHours,
  maxHours,
  minNm,
  maxNm,
  speedKnots,
  roundTrip,
  startDate,
  departureMinutes,
  mastHeightFeet,
  draftFeet,
  windAware,
  hasWind,
  windStatus,
  squareLanes,
  lanesStatus,
  onDaysChange,
  onMinHoursChange,
  onMaxHoursChange,
  onSpeedChange,
  onRoundTripChange,
  onStartDateChange,
  onDepartureChange,
  onMastHeightChange,
  onDraftChange,
  onWindAwareChange,
  onSquareLanesChange,
}: TripControlsProps) {
  const note = windStatusNote(windAware, hasWind, windStatus);
  const minHoursInput = useNumberInput(minHours, onMinHoursChange);
  const maxHoursInput = useNumberInput(maxHours, onMaxHoursChange);
  const mastInput = useNumberInput(mastHeightFeet, onMastHeightChange);
  const draftInput = useNumberInput(draftFeet, onDraftChange);
  const speedInput = useNumberInput(speedKnots, onSpeedChange);

  return (
    <div className="trip-settings">
      <h2>Schedule</h2>
      <fieldset>
        <legend className={fieldLabel}>Days</legend>
        <div className="day-options">
          {Array.from({ length: MAX_TRIP_DAYS - MIN_TRIP_DAYS + 1 }, (_, i) => i + MIN_TRIP_DAYS).map(
            (value) => (
              <button
                key={value}
                type="button"
                aria-pressed={value === days}
                onClick={() => onDaysChange(value)}
                className={cx(
                  value === days ? button({ variant: "primary" }) : button({ variant: "secondary" }),
                  css({ flex: "1", paddingInline: "0" })
                )}
              >
                {value}
              </button>
            )
          )}
        </div>
      </fieldset>

      <div className="departure-fields">
        <div className={css({ flex: "2", display: "flex", flexDirection: "column", gap: "2" })}>
          <label htmlFor="start-date" className={fieldLabel}>
            Start date
          </label>
          <input
            id="start-date"
            type="date"
            value={startDate}
            onChange={(e) => {
              // An empty or half-typed date would otherwise be handed
              // straight to the forecast request as a 400.
              if (isIsoDate(e.target.value)) onStartDateChange(e.target.value);
            }}
            className={numberInput}
          />
        </div>
        <div className={css({ flex: "1", display: "flex", flexDirection: "column", gap: "2" })}>
          <label htmlFor="departure" className={fieldLabel}>
            Depart
          </label>
          <input
            id="departure"
            type="time"
            value={formatClock(departureMinutes)}
            onChange={(e) => {
              const minutes = parseClock(e.target.value);
              if (minutes !== null) onDepartureChange(minutes);
            }}
            className={numberInput}
          />
        </div>
      </div>
      <label className={checkboxRow}>
        <input
          type="checkbox"
          checked={roundTrip}
          onChange={(e) => onRoundTripChange(e.target.checked)}
          className={css({ cursor: "pointer", accentColor: "accent" })}
        />
        Round trip (end back at the start)
      </label>

      <h2>Boat and daily range</h2>
      <div className="range-fields">
        <div className={css({ flex: "1", display: "flex", flexDirection: "column", gap: "2" })}>
          <label htmlFor="min-hours" className={fieldLabel}>
            Min / day (hrs)
          </label>
          <input
            id="min-hours"
            type="number"
            min={MIN_DAY_HOURS}
            max={maxHours}
            step={0.5}
            inputMode="decimal"
            value={minHoursInput.inputValue}
            onChange={minHoursInput.onInputChange}
            onBlur={minHoursInput.onBlur}
            className={numberInput}
          />
        </div>
        <div className={css({ flex: "1", display: "flex", flexDirection: "column", gap: "2" })}>
          <label htmlFor="max-hours" className={fieldLabel}>
            Max / day (hrs)
          </label>
          <input
            id="max-hours"
            type="number"
            min={minHours}
            max={MAX_DAY_HOURS}
            step={0.5}
            inputMode="decimal"
            value={maxHoursInput.inputValue}
            onChange={maxHoursInput.onInputChange}
            onBlur={maxHoursInput.onBlur}
            className={numberInput}
          />
        </div>
        <div className={css({ flex: "1", display: "flex", flexDirection: "column", gap: "2" })}>
          <label htmlFor="speed-kt" className={fieldLabel}>
            Speed (kt)
          </label>
          <input
            id="speed-kt"
            type="number"
            min={MIN_SPEED_KNOTS}
            max={MAX_SPEED_KNOTS}
            step={0.5}
            inputMode="decimal"
            value={speedInput.inputValue}
            onChange={speedInput.onInputChange}
            onBlur={speedInput.onBlur}
            className={numberInput}
          />
        </div>
      </div>

      <p className={css({ fontSize: "label", lineHeight: "label", color: "ink.muted" })}>
        {minHours} to {maxHours} hrs at {speedKnots} kt reaches {minNm.toFixed(0)} to {maxNm.toFixed(0)} nm per day.
      </p>

      <div className="clearance">
        <div>
          <label htmlFor="mast-height" className={fieldLabel}>
            Mast (ft)
          </label>
          <input
            id="mast-height"
            aria-describedby="mast-hint"
            inputMode="numeric"
            type="number"
            min={MIN_MAST_HEIGHT_FEET}
            max={MAX_MAST_HEIGHT_FEET}
            step={1}
            value={mastInput.inputValue}
            onChange={mastInput.onInputChange}
            onBlur={mastInput.onBlur}
            className={numberInput}
          />
        </div>
        <p id="mast-hint" className={css({ fontSize: "label", lineHeight: "label", color: "ink.muted" })}>
          Height above water plus {AIR_DRAFT_MARGIN_FEET} ft for gear requires {airDraftFor(mastHeightFeet)} ft
          of clearance. The planner avoids lower fixed spans and flags opening bridges.
        </p>
      </div>

      <div className="clearance">
        <div>
          <label htmlFor="draft" className={fieldLabel}>
            Draft (ft)
          </label>
          <input
            id="draft"
            aria-describedby="draft-hint"
            inputMode="decimal"
            type="number"
            min={MIN_DRAFT_FEET}
            max={MAX_DRAFT_FEET}
            step={0.5}
            value={draftInput.inputValue}
            onChange={draftInput.onInputChange}
            onBlur={draftInput.onBlur}
            className={numberInput}
          />
        </div>
        <p id="draft-hint" className={css({ fontSize: "label", lineHeight: "label", color: "ink.muted" })}>
          Draft plus {UNDER_KEEL_MARGIN_FEET} ft under the keel requires {depthFor(draftFeet)} ft at low tide. The
          planner looks for deeper water and warns where charts show less. US waters only.
        </p>
      </div>
      <p className={css({ fontSize: "label", lineHeight: "label", color: "ink.muted" })}>
        This device remembers your mast and draft.
      </p>

      <div className={css({ display: "flex", flexDirection: "column", gap: "1" })}>
        <label className={checkboxRow}>
          <input
            type="checkbox"
            aria-describedby="lanes-hint"
            checked={squareLanes}
            onChange={(e) => onSquareLanesChange(e.target.checked)}
            className={css({ cursor: "pointer", accentColor: "accent" })}
          />{" "}
          Cross shipping lanes at right angles
        </label>
        <p
          id="lanes-hint"
          className={css({ fontSize: "label", lineHeight: "label", color: "ink.muted", paddingLeft: "6" })}
        >
          {lanesNote(lanesStatus)}
        </p>
      </div>

      <div className={css({ display: "flex", flexDirection: "column", gap: "1" })}>
        <label className={checkboxRow}>
          <input
            type="checkbox"
            checked={windAware}
            disabled={!hasWind}
            onChange={(e) => onWindAwareChange(e.target.checked)}
            className={css({ cursor: "pointer", accentColor: "accent" })}
          />
          Let the forecast shape the plan
        </label>
        {note === null ? (
          <p className={css({ fontSize: "label", lineHeight: "label", color: "ink.muted", paddingLeft: "6" })}>
            Favor shorter or sheltered legs in headwinds.
          </p>
        ) : (
          <p className={css({ fontSize: "label", lineHeight: "label", color: "ink.muted", paddingLeft: "6" })}>{note}</p>
        )}
      </div>
    </div>
  );
}

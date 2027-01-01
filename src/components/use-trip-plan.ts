"use client";

import { useCallback, useMemo, useState } from "react";
import { usePassCurrents, useWindField, type FetchStatus } from "./use-conditions";
import type { Composition } from "@/composition-root";
import { addDaysIso, todayIso, type IsoDate } from "@/domain/calendar";
import { DEFAULT_DEPARTURE_MINUTES, localTimeToMs } from "@/domain/clock";
import { saveBoat, useSavedBoat } from "./use-device-storage";
import { clampMastHeight } from "@/domain/obstruction";
import { clampDraft } from "@/domain/draft";
import { WIND_PENALTY_WEIGHT } from "@/domain/wind";
import {
  clampDayHours,
  clampSpeed,
  clampTripDays,
  dayLengthRangeFor,
  DEFAULT_MAX_DAY_HOURS,
  DEFAULT_MIN_DAY_HOURS,
  DEFAULT_SPEED_KNOTS,
  type TripDay,
} from "@/domain/trip";
import type { DayConditions } from "@/application/day-conditions";
import type { Coordinates } from "@/domain/location";
import type { LaneNetwork, MeshGraph } from "@ivanoats/water-routing";
import type { SharedTripState } from "@/application/shareable-trip-url";

/**
 * Realistic plans stay far below this; it mirrors the API route's own
 * cap so an unusually pass-heavy trip degrades to its earliest days
 * rather than failing the whole request.
 */
const MAX_PASSES_PER_REQUEST = 24;

export interface TripPlan {
  readonly days: number;
  readonly minHours: number;
  readonly maxHours: number;
  /** Derived from the hour window and speed — what the planner filters on. */
  readonly minNm: number;
  readonly maxNm: number;
  readonly speedKnots: number;
  readonly startSlug: string | null;
  readonly firstDestinationSlug: string | null;
  readonly roundTrip: boolean;
  readonly customEndSlug: string | null;
  readonly endSlug: string | null;
  readonly tripDays: readonly TripDay[];
  /** Every stop in order, including the start — for map markers. */
  readonly stopSlugs: readonly string[];
  readonly totalNm: number;

  readonly startDate: IsoDate;
  /** Minutes past local midnight the boat gets underway each day. */
  readonly departureMinutes: number;
  /** Mast height above the water, in feet. */
  readonly mastHeightFeet: number;
  /** Depth of the keel below the water, in feet. */
  readonly draftFeet: number;
  /** Whether the forecast is allowed to shape which stops get picked. */
  readonly windAware: boolean;
  /** Whether drawn tracks should cross shipping lanes at right angles. */
  readonly squareLanes: boolean;
  /** True once a forecast covering these dates has actually arrived. */
  readonly hasWind: boolean;
  readonly windStatus: FetchStatus;
  readonly currentsStatus: FetchStatus;
  readonly dayConditions: readonly DayConditions[];
  /** Actual user pins, excluding temporary locks loaded from a shared URL. */
  readonly pinnedDays: readonly number[];

  setDays(days: number): void;
  setMinHours(hours: number): void;
  setMaxHours(hours: number): void;
  setSpeedKnots(knots: number): void;
  setStartSlug(slug: string | null): void;
  setFirstDestinationSlug(slug: string | null): void;
  /** Trade the start and the first destination. */
  swapEnds(): void;
  setRoundTrip(roundTrip: boolean): void;
  setCustomEndSlug(slug: string | null): void;
  setStartDate(date: IsoDate): void;
  setDepartureMinutes(minutes: number): void;
  setMastHeightFeet(feet: number): void;
  setDraftFeet(feet: number): void;
  setWindAware(windAware: boolean): void;
  setSquareLanes(squareLanes: boolean): void;
  /** Pin a specific destination for a day (2..N). */
  setDayDestination(dayNumber: number, slug: string): void;
  /** Drop a pin so the day goes back to being auto-picked. */
  clearDayDestination(dayNumber: number): void;
  /** Swap an auto-picked day to the next-best candidate. */
  cycleDayDestination(dayNumber: number): void;
  isPinned(dayNumber: number): boolean;
}

const initialPinnedOverrides = (
  initialState: SharedTripState | null
): ReadonlyMap<number, string> => {
  const pins = new Map<number, string>();
  if (initialState === null) return pins;
  for (const day of initialState.pinnedDays) {
    const slug = initialState.stopSlugs[day];
    if (slug !== undefined) pins.set(day, slug);
  }
  return pins;
};

const initialSharedLocks = (
  initialState: SharedTripState | null
): ReadonlyMap<number, string> => {
  const locks = new Map<number, string>();
  if (initialState === null) return locks;
  const fixedEnd = initialState.roundTrip || initialState.customEndSlug !== null;
  for (let day = 2; day <= initialState.days; day++) {
    if (initialState.pinnedDays.includes(day)) continue;
    if (fixedEnd && initialState.days > 1 && day === initialState.days) continue;
    const slug = initialState.stopSlugs[day];
    if (slug !== undefined) locks.set(day, slug);
  }
  return locks;
};

export const useTripPlan = (
  composition: Composition,
  initialState: SharedTripState | null = null,
  mesh: MeshGraph | null = null,
  laneNetwork: LaneNetwork | null = null
): TripPlan => {
  const [days, setDaysState] = useState(initialState?.days ?? 1);
  const [minHours, setMinHoursState] = useState(
    initialState?.minHours ?? DEFAULT_MIN_DAY_HOURS
  );
  const [maxHours, setMaxHoursState] = useState(
    initialState?.maxHours ?? DEFAULT_MAX_DAY_HOURS
  );
  const [speedKnots, setSpeedKnotsState] = useState(
    initialState?.speedKnots ?? DEFAULT_SPEED_KNOTS
  );
  const [startSlug, setStartSlugState] = useState<string | null>(
    initialState?.startSlug ?? null
  );
  const [firstDestinationSlug, setFirstDestinationSlugState] = useState<string | null>(
    initialState?.firstDestinationSlug ?? null
  );
  const [roundTrip, setRoundTripState] = useState(initialState?.roundTrip ?? false);
  const [customEndSlug, setCustomEndSlugState] = useState<string | null>(
    initialState?.customEndSlug ?? null
  );
  const [overrides, setOverrides] = useState<ReadonlyMap<number, string>>(() =>
    initialPinnedOverrides(initialState)
  );
  const [sharedLocks, setSharedLocks] = useState<ReadonlyMap<number, string>>(() =>
    initialSharedLocks(initialState)
  );
  const [startDate, setStartDateState] = useState<IsoDate>(
    initialState?.startDate ?? todayIso
  );
  const [departureMinutes, setDepartureMinutes] = useState(
    initialState?.departureMinutes ?? DEFAULT_DEPARTURE_MINUTES
  );
  const [windAware, setWindAwareState] = useState(initialState?.windAware ?? true);
  const [squareLanes, setSquareLanes] = useState(initialState?.squareLanes ?? false);
  // A shared trip keeps the boat in its link. Only typing a new value
  // replaces the boat saved on this device.
  const savedBoat = useSavedBoat();
  const [chosenMast, setMastHeightState] = useState(initialState?.mastHeightFeet ?? null);
  const [chosenDraft, setDraftFeet] = useState(initialState?.draftFeet ?? null);
  const mastHeightFeet = chosenMast ?? savedBoat.mastHeightFeet;
  const draftFeet = chosenDraft ?? savedBoat.draftFeet;

  const releaseSharedLocks = useCallback(() => {
    setSharedLocks((previous) => (previous.size === 0 ? previous : new Map()));
  }, []);

  const setMastHeightFeet = useCallback((feet: number) => {
    releaseSharedLocks();
    const mast = clampMastHeight(feet);
    setMastHeightState(mast);
    saveBoat({ mastHeightFeet: mast });
  }, [releaseSharedLocks]);

  const changeDraft = useCallback((feet: number) => {
    releaseSharedLocks();
    const draft = clampDraft(feet);
    setDraftFeet(draft);
    saveBoat({ draftFeet: draft });
  }, [releaseSharedLocks]);

  // Speed feeds the planner here: the hour window the user set converts
  // to a distance window, so a faster boat genuinely reaches further
  // stops in the same day rather than just reporting shorter times.
  const range = useMemo(
    () => dayLengthRangeFor({ minHours, maxHours }, speedKnots),
    [minHours, maxHours, speedKnots]
  );

  const setMinHours = useCallback((hours: number) => {
    releaseSharedLocks();
    setMinHoursState(clampDayHours(hours));
  }, [releaseSharedLocks]);
  const setMaxHours = useCallback((hours: number) => {
    releaseSharedLocks();
    setMaxHoursState(clampDayHours(hours));
  }, [releaseSharedLocks]);

  const setSpeedKnots = useCallback((knots: number) => {
    releaseSharedLocks();
    setSpeedKnotsState(clampSpeed(knots));
  }, [releaseSharedLocks]);
  const setStartSlug = useCallback((slug: string | null) => {
    releaseSharedLocks();
    setStartSlugState(slug);
  }, [releaseSharedLocks]);
  const setFirstDestinationSlug = useCallback((slug: string | null) => {
    releaseSharedLocks();
    setFirstDestinationSlugState(slug);
  }, [releaseSharedLocks]);
  const swapEnds = useCallback(() => {
    setStartSlug(firstDestinationSlug);
    setFirstDestinationSlug(startSlug);
  }, [setStartSlug, setFirstDestinationSlug, startSlug, firstDestinationSlug]);
  const setRoundTrip = useCallback((next: boolean) => {
    releaseSharedLocks();
    setRoundTripState(next);
  }, [releaseSharedLocks]);
  const setCustomEndSlug = useCallback((slug: string | null) => {
    releaseSharedLocks();
    setCustomEndSlugState(slug);
  }, [releaseSharedLocks]);
  const setStartDate = useCallback((date: IsoDate) => {
    releaseSharedLocks();
    setStartDateState(date);
  }, [releaseSharedLocks]);
  const setWindAware = useCallback((next: boolean) => {
    releaseSharedLocks();
    setWindAwareState(next);
  }, [releaseSharedLocks]);

  // The forecast is fetched from the dates alone, before any destination
  // is known, which is what lets it feed back into ranking below without
  // the plan and the weather each waiting on the other.
  const { windField, status: windStatus } = useWindField(
    composition.windZones,
    startDate,
    days,
    true
  );

  const coordinatesBySlug = useMemo(
    () =>
      new Map<string, Coordinates>(
        composition.locationRepository
          .list()
          .map((location) => [location.slug, { lat: location.lat, lon: location.lon }] as const)
      ),
    [composition]
  );

  const weather = useMemo(
    () =>
      windAware && windField.hasData
        ? { startDate, windField, coordinatesBySlug, weight: WIND_PENALTY_WEIGHT }
        : undefined,
    [windAware, windField, startDate, coordinatesBySlug]
  );

  // A round trip finishes where it started; otherwise the user may still
  // name an end point, and absent both the trip just wanders one-way.
  const endSlug = roundTrip ? startSlug : customEndSlug;

  const planningOverrides = useMemo(() => {
    if (sharedLocks.size === 0) return overrides;
    const combined = new Map(sharedLocks);
    for (const [day, slug] of overrides) combined.set(day, slug);
    return combined;
  }, [overrides, sharedLocks]);

  const tripRequest = useMemo(
    () =>
      startSlug === null
        ? null
        : {
            startSlug,
            firstDestinationSlug,
            endSlug,
            days,
            range,
            overrides: planningOverrides,
            weather,
            mastHeightFeet,
            draftFeet,
          },
    [
      startSlug,
      firstDestinationSlug,
      endSlug,
      days,
      range,
      planningOverrides,
      weather,
      mastHeightFeet,
      draftFeet,
    ]
  );

  const lanesToCross = squareLanes ? laneNetwork : null;
  const tripDays = useMemo(
    () => tripRequest === null ? [] : composition.planTrip(tripRequest, mesh, lanesToCross),
    [composition, tripRequest, mesh, lanesToCross]
  );

  const scheduleRequest = useMemo(
    () => ({ tripDays, startDate, departureMinutes, speedKnots }),
    [tripDays, startDate, departureMinutes, speedKnots]
  );

  // Which passes the plan crosses has to be settled before predictions
  // can be asked for — there's no point fetching all 47 stations to show
  // the two a day actually goes through.
  const passIds = useMemo(() => {
    const ids = new Set<string>();
    for (const day of composition.passTransits(scheduleRequest)) {
      for (const transit of day.transits) ids.add(transit.pass.id);
    }
    return [...ids].slice(0, MAX_PASSES_PER_REQUEST);
  }, [composition, scheduleRequest]);

  // A day either side of the trip, so a pre-dawn start or an ETA that
  // slips past midnight still lands inside the predicted window.
  const currentsFromMs = useMemo(
    () => localTimeToMs(addDaysIso(startDate, -1), 0),
    [startDate]
  );
  const currentsToMs = useMemo(
    () => localTimeToMs(addDaysIso(startDate, days + 1), 0),
    [startDate, days]
  );

  const { currentsByPassId, status: currentsStatus } = usePassCurrents(
    passIds,
    currentsFromMs,
    currentsToMs
  );

  const dayConditions = useMemo(
    () => composition.dayConditions(scheduleRequest, windField, currentsByPassId),
    [composition, scheduleRequest, windField, currentsByPassId]
  );

  const setDays = useCallback((next: number) => {
    const clamped = clampTripDays(next);
    releaseSharedLocks();
    setDaysState(clamped);
    // Drop pins for days that no longer exist, so shortening then
    // re-lengthening a trip doesn't resurrect stale choices.
    setOverrides((prev) => {
      const kept = new Map<number, string>();
      for (const [day, slug] of prev) if (day <= clamped) kept.set(day, slug);
      return kept;
    });
  }, [releaseSharedLocks]);

  const setDayDestination = useCallback((dayNumber: number, slug: string) => {
    setSharedLocks((previous) => {
      const next = new Map(previous);
      for (const day of [...next.keys()]) if (day >= dayNumber) next.delete(day);
      return next;
    });
    setOverrides((prev) => {
      const next = new Map(prev);
      next.set(dayNumber, slug);
      // Later pins were chosen relative to a different upstream stop,
      // so they no longer reflect an intentional choice — reset them
      // to auto rather than silently keeping a now-arbitrary leg.
      for (const day of [...next.keys()]) if (day > dayNumber) next.delete(day);
      return next;
    });
  }, []);

  const clearDayDestination = useCallback((dayNumber: number) => {
    setSharedLocks((previous) => {
      const next = new Map(previous);
      for (const day of [...next.keys()]) if (day >= dayNumber) next.delete(day);
      return next;
    });
    setOverrides((prev) => {
      const next = new Map(prev);
      next.delete(dayNumber);
      for (const day of [...next.keys()]) if (day > dayNumber) next.delete(day);
      return next;
    });
  }, []);

  const cycleDayDestination = useCallback(
    (dayNumber: number) => {
      if (tripRequest === null) return;
      // The planner itself picks, so the next stop has the same origin,
      // exclusions, return-shaping and wind the day was picked with.
      const next = composition.nextDestination(tripRequest, dayNumber, mesh);
      if (next !== null) setDayDestination(dayNumber, next);
    },
    [composition, tripRequest, setDayDestination, mesh]
  );

  const stopSlugs = useMemo(() => {
    if (startSlug === null) return [];
    const stops = [startSlug];
    for (const day of tripDays) {
      if (day.route !== null && day.toSlug !== null) stops.push(day.toSlug);
    }
    return stops;
  }, [startSlug, tripDays]);

  const totalNm = useMemo(
    () => tripDays.reduce((sum, day) => sum + (day.route?.totalNm ?? 0), 0),
    [tripDays]
  );

  const isPinned = useCallback((dayNumber: number) => overrides.has(dayNumber), [overrides]);
  const pinnedDays = useMemo(() => [...overrides.keys()].sort((a, b) => a - b), [overrides]);

  return {
    days,
    minHours,
    maxHours,
    minNm: range.minNm,
    maxNm: range.maxNm,
    speedKnots,
    startSlug,
    firstDestinationSlug,
    roundTrip,
    customEndSlug,
    endSlug,
    tripDays,
    stopSlugs,
    totalNm,
    startDate,
    departureMinutes,
    mastHeightFeet,
    draftFeet,
    windAware,
    squareLanes,
    hasWind: windField.hasData,
    windStatus,
    currentsStatus,
    dayConditions,
    pinnedDays,
    setDays,
    setMinHours,
    setMaxHours,
    setSpeedKnots,
    setStartSlug,
    setFirstDestinationSlug,
    swapEnds,
    setRoundTrip,
    setCustomEndSlug,
    setStartDate,
    setDepartureMinutes,
    setMastHeightFeet,
    setDraftFeet: changeDraft,
    setWindAware,
    setSquareLanes,
    setDayDestination,
    clearDayDestination,
    cycleDayDestination,
    isPinned,
  };
};

import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import type { DayConditions } from "@/application/day-conditions";
import type { Obstruction } from "@/domain/obstruction";
import type { TripDay } from "@/domain/trip";
import { TripResult } from "../panels/trip-result";

const day = (dayNumber: number, nm: number | null, leg = {}): TripDay => ({
  dayNumber,
  fromSlug: "a",
  toSlug: nm === null ? null : "b",
  source: "manual",
  route: nm === null ? null : {
    legs: [{ from: "a", to: "b", nm, hrMin: "0:00", via: [], ...leg }],
    totalNm: nm,
    totalHrMin: "0:00",
  },
});

const calm = (dayNumber: number, date: DayConditions["date"]): DayConditions =>
  ({ dayNumber, date, wind: null, passes: [] });

const show = (props: Partial<Parameters<typeof TripResult>[0]>) => {
  render(
    <TripResult
      tripDays={[day(1, 31)]}
      totalNm={31}
      speedKnots={6}
      departureMinutes={480}
      mastHeightFeet={50}
      dayConditions={[]}
      checking={false}
      obstructionsFor={() => []}
      {...props}
    />
  );
  return screen.queryByRole("group")?.textContent ?? null;
};

it("sums up a one-day trip", () => {
  const text = show({});
  expect(text).toContain("31.0 nm · 5:10 underway");
  expect(text).toContain("Arrive about 13:10 at 6 kt");
  expect(text).not.toContain("warning");
});

it("dates the last arrival of a longer trip, past midnight too", () => {
  expect(show({
    tripDays: [day(1, 31), day(2, 99)],
    dayConditions: [calm(1, "2026-12-31"), calm(2, "2027-01-01")],
  })).toContain("Arrive about Fri 1 Jan, 00:30 +1d");
});

it("says when a later day has no stop", () => {
  const text = show({ tripDays: [day(1, 31), day(2, null)] });
  expect(text).toContain("1 of 2 days have a stop");
  expect(text).not.toContain("Arrive");
});

const troubled = {
  tripDays: [day(1, 31, {
    obstructionIds: ["low", "high"],
    shallows: [{ lat: 48, lon: -123, nm: 0.1, leastFeet: 0, mostFeet: 0 }],
  })],
  obstructionsFor: () => [
    { id: "low", name: "Low", lat: 48, lon: -123, clearanceFeet: 30, opens: true },
    { id: "high", name: "High", lat: 48, lon: -123, clearanceFeet: 90, opens: false },
  ] as unknown as Obstruction[],
};

it("counts warnings by kind and skips a bridge the boat clears", () => {
  expect(show(troubled)).toContain("2 warnings: shallow water 1, bridges 1");
});

it("waits for the checks before it counts", () => {
  const text = show({ ...troubled, checking: true });
  expect(text).toContain("Checking depths");
  expect(text).not.toContain("warnings");
});

it("stays away until a day has a route", () => {
  expect(show({ tripDays: [day(1, null)] })).toBeNull();
});

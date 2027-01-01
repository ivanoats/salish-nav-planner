"use client";

import { useMemo, useSyncExternalStore } from "react";
import { DEFAULT_DRAFT_FEET, clampDraft } from "@/domain/draft";
import { DEFAULT_MAST_HEIGHT_FEET, clampMastHeight } from "@/domain/obstruction";

const BOAT_KEY = "nav-planner:boat";
const RECENT_KEY = "nav-planner:recent-places";
const MAX_RECENT_PLACES = 5;

const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
};

// Storage throws when the browser blocks it. The planner then works as it
// would on a first visit.
const read = (key: string): string | null => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};

const write = (key: string, value: unknown) => {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    return;
  }
  for (const listener of listeners) listener();
};

const parse = (raw: string | null): unknown => {
  if (raw === null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

/** Null on the server and while hydrating, so both render the same page. */
const useStored = (key: string) =>
  useSyncExternalStore(subscribe, () => read(key), () => null);

export interface SavedBoat {
  readonly mastHeightFeet: number;
  readonly draftFeet: number;
}

const parseBoat = (raw: string | null): SavedBoat => {
  const boat = (parse(raw) ?? {}) as Partial<Record<keyof SavedBoat, unknown>>;
  const { mastHeightFeet: mast, draftFeet: draft } = boat;
  return {
    mastHeightFeet:
      typeof mast === "number" && clampMastHeight(mast) === mast ? mast : DEFAULT_MAST_HEIGHT_FEET,
    draftFeet: typeof draft === "number" && clampDraft(draft) === draft ? draft : DEFAULT_DRAFT_FEET,
  };
};

/** The last mast and draft typed on this device, or the defaults. */
export const useSavedBoat = (): SavedBoat => {
  const raw = useStored(BOAT_KEY);
  return useMemo(() => parseBoat(raw), [raw]);
};

/** Saves only what changed, so trying one value on a shared trip keeps the other. */
export const saveBoat = (change: Partial<SavedBoat>) =>
  write(BOAT_KEY, { ...parseBoat(read(BOAT_KEY)), ...change });

const parsePlaces = (raw: string | null): string[] => {
  const places = parse(raw);
  return Array.isArray(places)
    ? [...new Set(places.filter((slug): slug is string => typeof slug === "string"))].slice(0, MAX_RECENT_PLACES)
    : [];
};

/** Slugs of the places last picked on this device, newest first. */
export const useRecentPlaces = (): readonly string[] => {
  const raw = useStored(RECENT_KEY);
  return useMemo(() => parsePlaces(raw), [raw]);
};

export const rememberPlace = (slug: string) =>
  write(RECENT_KEY, [slug, ...parsePlaces(read(RECENT_KEY)).filter((other) => other !== slug)]
    .slice(0, MAX_RECENT_PLACES));

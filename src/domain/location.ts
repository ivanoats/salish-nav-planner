import type { Coordinates } from "@ivanoats/water-routing";

export type { Coordinates };

export type Region = "US" | "CA";

export interface Location extends Coordinates {
  readonly slug: string;
  readonly name: string;
  /** Names the actual planning endpoint when it differs from the harbour. */
  readonly itineraryName?: string;
  readonly region: Region;
}

/** The bridge joins two reviewed legs but cannot serve as a trip stop. */
export const isTripStop = (slug: string): boolean => slug !== "deception_pass";

export function endpointName(place: Pick<Location, "name" | "itineraryName">): string {
  return place.itineraryName ?? place.name;
}

export function itineraryNameOf(
  places: ReadonlyMap<string, Pick<Location, "name" | "itineraryName">>,
  slug: string
): string | undefined {
  const place = places.get(slug);
  return place === undefined ? undefined : endpointName(place);
}

/** A named passage/strait with no own nwcruising.net page, curated by hand. */
export interface Waypoint extends Coordinates {
  readonly name: string;
  /** Alternate spellings/forms that should resolve to this waypoint's coordinates. */
  readonly aliases?: readonly string[];
  /** Optional curated water corridor for route polyline generation, stored in one canonical direction. */
  readonly corridor?: readonly Coordinates[];
}

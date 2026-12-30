import { normalizeName } from "./slug";
import type { Shallow } from "@ivanoats/water-routing";
import type { LonLat } from "./route-line";

/** One scraped nwcruising.net table row: a direct link between two locations. */
export interface RouteEdge {
  readonly from: string; // Location slug
  readonly to: string; // Location slug
  readonly nm: number;
  readonly hrMin: string; // "H:MM" as published, e.g. "8:34"
  readonly via: readonly string[];
  readonly routeUrl: string;
}

/** One hop of a planned route, resolved to its endpoint locations. */
export interface RouteLeg {
  readonly from: string; // Location slug
  readonly to: string; // Location slug
  readonly nm: number;
  readonly hrMin: string;
  readonly via: readonly string[];
  /**
   * Ids of bridges this hop goes under. Empty when the graph was built
   * without obstruction geometry.
   */
  readonly obstructionIds?: readonly string[];
  /**
   * Fixed spans too low for this mast that the water network shows no
   * reasonable way around. It is empty where the water is too shallow
   * instead. The planner drops such a hop and plans again.
   */
  readonly blockedBy?: readonly string[];
  /** Where the track may be too shallow for the boat at low tide. */
  readonly shallows?: readonly Shallow[];
  readonly track?: {
    readonly source: "mesh" | "approximate";
    readonly coordinates: readonly LonLat[];
  };
  /** Set when the skipper asked for right-angle crossings and this leg needed them. */
  readonly laneCrossing?: {
    /** False when no such track fits the leg, so it keeps its usual one. */
    readonly square: boolean;
    /** How much longer the drawn track became. Negative when it got shorter. */
    readonly extraNm: number;
  };
}

export interface PlannedRoute {
  readonly legs: readonly RouteLeg[];
  readonly totalNm: number;
  readonly totalHrMin: string;
}

// Both table rows refer to route.0283. Only the Illahee row names the
// passage. Preserve any separately named alternative in future tables.
export const isIllaheeViaAgate = ({ from, to, via }: Pick<RouteLeg, "from" | "to" | "via">) =>
  ((from === "shilshole" && to === "illahee") || (from === "illahee" && to === "shilshole")) &&
  via.every((name) => ["agate passage", "agate pass"].includes(normalizeName(name)));

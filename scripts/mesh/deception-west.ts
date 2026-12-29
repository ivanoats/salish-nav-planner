import type { LonLat } from "./types";

/**
 * Joins the lines west of Deception Pass, so that a trip up the west side of
 * Whidbey Island can turn north without going in under the bridge.
 *
 * The lines south to Admiralty Inlet and those north to Rosario Strait run
 * side by side here, but shared no vertex west of the bridge. Every point is
 * already a vertex of one of them, so none of those lines moves.
 *
 * US5SEAQH, edition 1. Charted at 36.5 m or more throughout, over 600 m from
 * land and 1.2 NM from the bridge.
 */
export const deceptionWestJoin: readonly LonLat[] = [
  // Orcas, Rosario and Thatcher Pass lines, north of Deception Island.
  [-122.67485, 48.41383],
  // The reviewed line to Port Townsend.
  [-122.68, 48.411],
  // Anacortes and Blakely Island lines.
  [-122.68621, 48.41958],
  // Skyline lines.
  [-122.68621, 48.42174],
];

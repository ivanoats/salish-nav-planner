import type { LonLat } from "./types";

/**
 * Joins the lines west of Deception Pass, so that a trip up the west side of
 * Whidbey Island can turn north without going in under the bridge.
 *
 * The lines south to Admiralty Inlet and those north to Rosario Strait run
 * side by side here, but shared no vertex west of the bridge. Every point is
 * already a vertex of one of them, so none of those lines moves.
 *
 * US5SEAQH, edition 1. Charted at 18.2 m or more throughout, 400 m or more from
 * land and over 1 NM from the bridge.
 */
export const deceptionWestJoin: readonly LonLat[] = [
  // Most lines out of the pass, north of Deception Island.
  [-122.67031, 48.4124],
  // The reviewed line to Port Townsend.
  [-122.68, 48.411],
  // Anacortes and Blakely Island lines.
  [-122.68621, 48.41958],
  // Skyline and Spencer Spit lines.
  [-122.68621, 48.4203],
  // Orcas and West Sound lines.
  [-122.68962, 48.42246],
];

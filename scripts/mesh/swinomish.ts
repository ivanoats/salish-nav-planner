import type { LonLat } from "./types";

/**
 * Swinomish Channel, drawn from the charts instead of the shoreline raster.
 *
 * The dredged cut is 30 m wide and the raster's cells are 80 m, so a line
 * traced through it cuts across the land at each bend. Nothing is traced
 * here: every route through the channel shares these exact points, and the
 * raster keeps the channel closed.
 */

// US5SEAQJ through US5SEAOH. The raster cuts across land near Hole in
// the Wall. See the depth limitation in docs/gpx-route-verification.md.
export const laConnerToOakHarbor: readonly LonLat[] = [
  [-122.4969, 48.40072],
  [-122.49723, 48.39255],
  [-122.49755, 48.39146],
  [-122.49812, 48.39058],
  [-122.50079, 48.38776],
  [-122.50227, 48.38691],
  [-122.50509, 48.38574],
  [-122.50614, 48.38461],
  [-122.50641, 48.38403],
  [-122.50762, 48.37858],
  [-122.50801, 48.37742],
  [-122.50989, 48.37532],
  [-122.51005, 48.37487],
  [-122.50931, 48.3736],
  [-122.50893, 48.37266],
  [-122.50952, 48.37153],
  [-122.51036, 48.37114],
  [-122.5129, 48.37068],
  [-122.55462, 48.36163],
  [-122.56, 48.3605],
  [-122.551, 48.35],
  [-122.522, 48.329],
  [-122.501, 48.315],
  [-122.495, 48.302],
  [-122.499, 48.29],
  [-122.521, 48.275],
  [-122.55, 48.264],
  [-122.6, 48.259],
  [-122.63, 48.256],
  [-122.64, 48.262],
  [-122.6415, 48.2685],
  [-122.643, 48.2705],
  [-122.6466, 48.2725],
  [-122.6495, 48.277],
];

// US5SEAQJ, US5SEARJ and US5SEARI. Down the middle of the dredged area, then
// through water charted at 3.6 m or more to the east end of Guemes Channel.
const laConnerNorth: readonly LonLat[] = [
  [-122.4969, 48.40072],
  [-122.49655, 48.41169],
  [-122.49713, 48.41306],
  [-122.50075, 48.41966],
  [-122.501, 48.42146],
  [-122.50112, 48.42574],
  [-122.49848, 48.43041],
  [-122.49837, 48.43081],
  [-122.49846, 48.43217],
  [-122.50149, 48.4378],
  [-122.51198, 48.44857],
  [-122.51369, 48.4507],
  [-122.51423, 48.45153],
  [-122.51438, 48.45257],
  [-122.5145, 48.45664],
  [-122.51502, 48.4588],
  [-122.5155, 48.4597],
  [-122.51674, 48.4609],
  [-122.52963, 48.47704],
  [-122.53844, 48.48805],
  [-122.54904, 48.50155],
  [-122.54892, 48.50277],
  [-122.54783, 48.50356],
  [-122.54781, 48.50615],
  [-122.55028, 48.50825],
  [-122.55652, 48.51244],
];

// US5SEAPI and US5SEAQI. The deep side of Skagit Bay, clear of the flats.
const skagitBayWest: readonly LonLat[] = [
  [-122.562, 48.36185],
  [-122.56412, 48.36618],
  [-122.5692, 48.3724],
  [-122.57158, 48.3779],
  [-122.57492, 48.38268],
  [-122.57529, 48.3861],
  [-122.57703, 48.38827],
  [-122.57701, 48.39069],
  [-122.57916, 48.39277],
  [-122.58062, 48.39575],
  [-122.58112, 48.39998],
];

const through = (longitude: number, latitude: number): LonLat[] => {
  const end = laConnerToOakHarbor.findIndex(([lon, lat]) => lon === longitude && lat === latitude);
  if (end === -1) throw new Error("The reviewed Oak Harbor line no longer passes a Swinomish exit");
  return laConnerToOakHarbor.slice(0, end + 1);
};

/** Each way out of La Conner, starting at the planning position. */
export const laConnerExits = {
  north: laConnerNorth,
  /** Skagit Bay and Saratoga Passage, on the reviewed Oak Harbor line. */
  south: through(-122.55, 48.264),
  /** Skagit Bay, then towards Deception Pass. */
  west: [...through(-122.56, 48.3605), ...skagitBayWest],
} as const satisfies Record<string, readonly LonLat[]>;

/**
 * The marked channel through Skagit Bay, south to north: from the south end of
 * the Swinomish line to the lines into Deception Pass.
 *
 * Every red mark from Skagit Bay Buoy 6 to Hope Island Light 16 stays to
 * starboard, by 140 m or more. The raster sees the flats east of them as open
 * water, so nothing is traced here. US5SEAPJ, US5SEAPI and US5SEAQI chart
 * 5.4 m or more all the way.
 */
export const skagitBay: readonly LonLat[] = [
  ...laConnerExits.south.slice(through(-122.56, 48.3605).length - 1).reverse(),
  ...skagitBayWest,
  [-122.59648, 48.41599],
];

type Exit = keyof typeof laConnerExits;

/** Which end of the channel each published leg leaves by, from its distance and via note. */
const exitBySlug: Readonly<Record<string, Exit>> = {
  anacortes: "north",
  bellingham: "north",
  blakely_island_marina: "north",
  clark_island: "north",
  rosario: "north",
  squalicum: "north",
  coupeville: "south",
  cornet_bay: "west",
  deception_pass: "west",
  james: "west",
  skyline: "west",
};

/** The channel out of La Conner towards a harbour, or null for a leg that does not start there. */
export const laConnerExitFor = (from: string, to: string): readonly LonLat[] | null => {
  if (from !== "la_conner") return null;
  const exit = exitBySlug[to];
  if (exit === undefined) {
    throw new Error(`Choose the end of Swinomish Channel that La Conner to ${to} leaves by`);
  }
  return laConnerExits[exit];
};

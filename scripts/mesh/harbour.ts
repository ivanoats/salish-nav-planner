import { snapToWater, type Cell } from "./router";
import type { LonLat } from "./types";
import type { WaterGrid } from "./water-grid";

interface HarbourPosition {
  readonly slug: string;
  readonly lon: number;
  readonly lat: number;
  readonly requireWaterCell?: boolean;
}

/** Regional builds skip excluded harbours, but still validate reviewed approaches inside the grid. */
export const snapHarbourToWater = (
  grid: WaterGrid,
  location: HarbourPosition,
  regional: boolean
): Cell | null => {
  const col = grid.col(location.lon);
  const row = grid.row(location.lat);
  const outside = col < 0 || col >= grid.cols || row < 0 || row >= grid.rows;
  if (regional && outside) return null;

  const harbour = snapToWater(grid, location.lon, location.lat, {
    // A reviewed point must occupy water itself. Searching farther could
    // reconnect it to the network across a headland.
    maxCells: location.requireWaterCell ? 0 : 90,
    wantClearance: 1,
  });
  if (harbour === null && location.requireWaterCell) {
    throw new Error(`${location.slug}: chart-reviewed approach is outside the mesh's water cells`);
  }
  return harbour;
};

// NOAA ENC screen in docs/gpx-route-verification.md. Preserve these bends
// exactly: the shoreline raster treats the Padilla Bay flats as open water.
const anacortesToBellingham: readonly LonLat[] = [
  [-122.593, 48.512],
  [-122.5902, 48.5145],
  [-122.5913, 48.52],
  [-122.5865, 48.5253],
  [-122.58, 48.526],
  [-122.5716, 48.526],
  // Between Huckleberry Island Light 6 and Saddlebag Island Light 7.
  [-122.563, 48.532],
  [-122.5631, 48.537],
  [-122.58, 48.556],
  [-122.584, 48.573],
  [-122.558, 48.685],
  // East of the Bellingham Bay anchorage, then north to the approach.
  [-122.533, 48.715],
  [-122.518, 48.727],
  [-122.509, 48.739],
  [-122.5085, 48.752],
];

export function reviewedHarbourEdge(from: HarbourPosition, to: HarbourPosition): LonLat[] | null {
  const reverse = to.slug === "anacortes";
  const start = reverse ? to : from;
  const end = reverse ? from : to;
  if (start.slug !== "anacortes" || !["bellingham", "squalicum"].includes(end.slug)) return null;

  // Never add an unchecked connector if either planning position moves.
  const first = anacortesToBellingham[0];
  const last = anacortesToBellingham.at(-1);
  if (first?.[0] !== start.lon || first[1] !== start.lat ||
      last?.[0] !== end.lon || last[1] !== end.lat) {
    throw new Error(`Recheck the charted corridor for ${start.slug} to ${end.slug}: endpoint moved`);
  }
  return reverse ? [...anacortesToBellingham].reverse() : [...anacortesToBellingham];
}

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

// US5SEAQJ through US5SEAOH. The raster cuts across land near Hole in
// the Wall. See the depth limitation in docs/gpx-route-verification.md.
const laConnerToOakHarbor: readonly LonLat[] = [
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

// NOAA ENC review and PUG1701 timing in docs/gpx-route-verification.md.
const cornetBayToPass: readonly LonLat[] = [
  [-122.624, 48.402],
  [-122.6226, 48.4035],
  [-122.6226, 48.4046],
  [-122.627, 48.406],
  [-122.64312, 48.40619],
  [-122.64474, 48.4062],
];

const passToPortTownsend: readonly LonLat[] = [
  [-122.64474, 48.4062],
  [-122.651, 48.406],
  [-122.66, 48.408],
  [-122.668, 48.4118],
  [-122.68, 48.411],
  [-122.725, 48.36],
  [-122.748, 48.338],
  [-122.762, 48.308],
  [-122.765, 48.29238],
  [-122.7748, 48.2428],
  [-122.78162, 48.22339],
  [-122.7748, 48.20902],
  [-122.745, 48.19],
  [-122.719, 48.173],
  [-122.752, 48.148],
  [-122.74073, 48.10985],
  [-122.76231, 48.10266],
  [-122.771, 48.10645],
];

const reviewedEdges = [
  { from: "cornet_bay", to: ["deception_pass"], line: cornetBayToPass },
  { from: "deception_pass", to: ["port_townsend"], line: passToPortTownsend },
  { from: "cornet_bay", to: ["port_townsend"], line: [...cornetBayToPass, ...passToPortTownsend.slice(1)] },
  { from: "anacortes", to: ["bellingham", "squalicum"], line: anacortesToBellingham },
  { from: "la_conner", to: ["oak_harbor"], line: laConnerToOakHarbor },
];

export function reviewedHarbourEdge(from: HarbourPosition, to: HarbourPosition): LonLat[] | null {
  const edge = reviewedEdges.find((item) =>
    (item.from === from.slug && item.to.includes(to.slug)) ||
    (item.from === to.slug && item.to.includes(from.slug))
  );
  if (!edge) return null;
  const line = edge.from === from.slug ? [...edge.line] : [...edge.line].reverse();

  // Never add an unchecked connector if either planning position moves.
  const first = line[0];
  const last = line.at(-1);
  if (first?.[0] !== from.lon || first[1] !== from.lat ||
      last?.[0] !== to.lon || last[1] !== to.lat) {
    throw new Error(`Recheck the charted corridor for ${from.slug} to ${to.slug}: endpoint moved`);
  }
  return line;
}

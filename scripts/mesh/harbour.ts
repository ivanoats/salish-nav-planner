import { laConnerExits, laConnerToOakHarbor } from "./swinomish";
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

// NOAA ENC review and PUG1701 timing in docs/gpx-route-verification.md.
const eastNarrows: readonly LonLat[] = [
  [-122.627, 48.406],
  [-122.64312, 48.40619],
  [-122.64474, 48.4062],
];

const westNarrows: readonly LonLat[] = [
  [-122.64474, 48.4062],
  [-122.651, 48.406],
  [-122.66, 48.408],
  [-122.668, 48.4118],
  [-122.68, 48.411],
];

const cornetBayToPass: readonly LonLat[] = [
  [-122.624, 48.402],
  [-122.6226, 48.4035],
  [-122.6226, 48.4046],
  ...eastNarrows,
];

const passToPortTownsend: readonly LonLat[] = [
  ...westNarrows,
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

// Keep the channel and narrows identical to the two earlier reviews.
const laConnerToStrait: readonly LonLat[] = [
  ...laConnerExits.west,
  [-122.59648, 48.41599],
  [-122.61124, 48.41312],
  [-122.623, 48.4075],
  ...eastNarrows,
  ...westNarrows.slice(1),
  [-122.708, 48.396],
  [-122.778, 48.409],
  [-122.805, 48.406],
  [-122.845, 48.405],
  [-122.929, 48.403],
  [-123.002, 48.401],
  [-123.115, 48.344],
];

const laConnerToPortAngeles: readonly LonLat[] = [
  ...laConnerToStrait,
  [-123.145, 48.307],
  [-123.165, 48.24],
  [-123.265, 48.185],
  [-123.33704, 48.18674],
  [-123.39497, 48.1314],
  [-123.4518, 48.128],
  [-123.45261, 48.12696],
];

// NOAA coverage ends near 123.185 W. The Canadian approach has only
// a shoreline screen. See the open CHS check in the verification notes.
const laConnerToVictoria: readonly LonLat[] = [
  ...laConnerToStrait,
  [-123.16, 48.35],
  [-123.21, 48.351],
  [-123.29502, 48.37718],
  [-123.30297, 48.38724],
  [-123.32114, 48.39012],
  [-123.33704, 48.39587],
  [-123.36317, 48.39802],
  [-123.38815, 48.40234],
  [-123.39951, 48.4124],
  [-123.39043, 48.4239],
  [-123.38815, 48.42461],
  [-123.3802, 48.42461],
  [-123.37793, 48.42533],
  [-123.3768, 48.42533],
];

const reviewedEdges = [
  { from: "la_conner", to: ["port_angeles"], line: laConnerToPortAngeles },
  { from: "la_conner", to: ["victoria"], line: laConnerToVictoria },
  { from: "cornet_bay", to: ["deception_pass"], line: cornetBayToPass },
  { from: "deception_pass", to: ["port_townsend"], line: passToPortTownsend },
  { from: "cornet_bay", to: ["port_townsend"], line: [...cornetBayToPass, ...passToPortTownsend.slice(1)] },
  { from: "anacortes", to: ["bellingham", "squalicum"], line: anacortesToBellingham },
  { from: "la_conner", to: ["oak_harbor"], line: laConnerToOakHarbor },
];

export const reviewedEdgeFor = (from: string, to: string) =>
  reviewedEdges.find((item) =>
    (item.from === from && item.to.includes(to)) ||
    (item.from === to && item.to.includes(from))
  );

export function reviewedHarbourEdge(from: HarbourPosition, to: HarbourPosition): LonLat[] | null {
  const edge = reviewedEdgeFor(from.slug, to.slug);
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

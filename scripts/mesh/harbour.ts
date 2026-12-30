import { laConnerExitFor, laConnerExits, laConnerToOakHarbor, skagitBay } from "./swinomish";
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

// The part of it that any leg north from Anacortes can share, to the deep water
// west of William Point.
const anacortesNorth = anacortesToBellingham.slice(0, 10);

// US5SEARI and US5SEASI. The same gap, from the north end of Swinomish Channel.
const laConnerPastSaddlebag: readonly LonLat[] = [
  ...laConnerExits.north,
  ...anacortesNorth.slice(6),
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

// Skagit Bay to the east end of the narrows.
const passApproach: readonly LonLat[] = [
  [-122.59648, 48.41599],
  [-122.61124, 48.41312],
  [-122.623, 48.4075],
];

// Keep the channel and narrows identical to the two earlier reviews.
const laConnerToStrait: readonly LonLat[] = [
  ...laConnerExits.west,
  ...passApproach,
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

// Saratoga Passage to the narrows, west of the Skagit Bay red marks.
const skagitBayToNarrows: readonly LonLat[] = [...skagitBay, ...passApproach.slice(1)];
const skagitBayToCornetBay: readonly LonLat[] = [
  ...skagitBayToNarrows,
  [-122.6226, 48.4046],
  [-122.6226, 48.4035],
  [-122.624, 48.402],
];
const skagitBayToPass: readonly LonLat[] = [...skagitBayToNarrows, ...eastNarrows];

const oakHarborToSkagitBay: readonly LonLat[] =
  laConnerToOakHarbor.slice(laConnerExits.south.length).reverse();

// Stop outside Ogden Point. A reversible edge cannot follow the separate
// Victoria boat lanes. Canadian depth review remains open for #53.
const laConnerToVictoria: readonly LonLat[] = [
  ...laConnerToStrait,
  [-123.16, 48.35],
  [-123.21, 48.351],
  // Cross both mapped traffic lanes on one leg before turning toward Victoria.
  [-123.281, 48.351],
  [-123.30297, 48.38724],
  [-123.32114, 48.39012],
  [-123.33704, 48.39587],
  [-123.36317, 48.39802],
  [-123.38815, 48.40234],
  [-123.39951, 48.4124],
];

// NOAA ENC review in docs/gpx-route-verification.md. The unconstrained
// shortest path goes south through Rich Passage instead of Agate Passage.
const shilsholeToIllahee: readonly LonLat[] = [
  // South entrance, clear of the breakwater.
  [-122.41116, 47.67754],
  [-122.41127, 47.67733],
  [-122.41148, 47.67688],
  [-122.41223, 47.67665],
  [-122.41419, 47.67762],
  [-122.418, 47.6799],
  // Cross both Puget Sound traffic lanes on one straight segment.
  [-122.433, 47.691],
  [-122.48, 47.69658],
  [-122.501, 47.7135],
  [-122.522, 47.726],
  [-122.544, 47.725],
  [-122.551, 47.7236],
  [-122.5561, 47.72075],
  [-122.5602, 47.7173],
  [-122.5626, 47.7154],
  // Middle of the fixed span, then the PUG1501 current station.
  [-122.56588, 47.71238],
  [-122.56715, 47.71102],
  [-122.569, 47.707],
  [-122.5705, 47.701],
  [-122.577, 47.687],
  // East of the charted military practice area. Stop offshore of the pier.
  [-122.588, 47.677],
  [-122.5965, 47.664],
  [-122.592, 47.654],
  [-122.586, 47.641],
  [-122.585, 47.618],
  [-122.5918, 47.6006],
];

// NOAA ENC checks in docs/gpx-route-verification.md. Cross the traffic
// lanes on a single segment, then take Colvos Passage west of Vashon.
const shilsholeToNarrows: readonly LonLat[] = [
  ...shilsholeToIllahee.slice(0, 5),
  [-122.42383, 47.6765],
  [-122.44428, 47.66788],
  [-122.44, 47.638],
  [-122.479, 47.63523],
  [-122.473, 47.57],
  [-122.47267, 47.53636],
  [-122.47381, 47.53133],
  [-122.47835, 47.52199],
  [-122.48517, 47.51121],
  [-122.49993, 47.48678],
  [-122.50788, 47.47743],
  [-122.52151, 47.45731],
  [-122.52606, 47.41851],
  [-122.53855, 47.39695],
  [-122.52946, 47.37179],
  [-122.55559, 47.32796],
  [-122.55445, 47.30783],
  [-122.53969, 47.28699],
  // Both central spans in US5SEABI, then the offshore marina junction.
  [-122.54877, 47.27118],
  [-122.565, 47.2495],
];

const narrowsToLongbranch: readonly LonLat[] = [
  [-122.565, 47.2495],
  [-122.58, 47.223],
  // South of the 9.1 m obstruction in US5OLMDH.
  [-122.605, 47.2035],
  [-122.65, 47.19],
  [-122.686, 47.188],
  [-122.704, 47.1935],
  [-122.73, 47.199],
  [-122.746, 47.2045],
  // Stop east of the Filucy Bay shallows and pontoons in US5OLMDF.
  [-122.75, 47.209],
];

const reviewedEdges = [
  { from: "shilshole", to: ["narrows_marina"], line: shilsholeToNarrows },
  { from: "narrows_marina", to: ["longbranch"], line: narrowsToLongbranch },
  { from: "shilshole", to: ["illahee"], line: shilsholeToIllahee },
  { from: "la_conner", to: ["port_angeles"], line: laConnerToPortAngeles },
  { from: "la_conner", to: ["victoria"], line: laConnerToVictoria },
  { from: "cornet_bay", to: ["deception_pass"], line: cornetBayToPass },
  { from: "deception_pass", to: ["port_townsend"], line: passToPortTownsend },
  { from: "cornet_bay", to: ["port_townsend"], line: [...cornetBayToPass, ...passToPortTownsend.slice(1)] },
  { from: "anacortes", to: ["bellingham", "squalicum"], line: anacortesToBellingham },
  { from: "la_conner", to: ["oak_harbor"], line: laConnerToOakHarbor },
  { from: "oak_harbor", to: ["cornet_bay"], line: [...oakHarborToSkagitBay, ...skagitBayToCornetBay] },
  { from: "oak_harbor", to: ["deception_pass"], line: [...oakHarborToSkagitBay, ...skagitBayToPass] },
];

export const reviewedEdgeFor = (from: string, to: string) =>
  reviewedEdges.find((item) =>
    (item.from === from && item.to.includes(to)) ||
    (item.from === to && item.to.includes(from))
  );

// The raster sees the Padilla Bay flats as open water, and these legs crossed them.
const northFromAnacortes: ReadonlySet<string> = new Set(["jones", "matia", "sandy_point", "sucia"]);
const northFromLaConner: ReadonlySet<string> = new Set(["bellingham", "clark_island", "squalicum"]);

/**
 * The charted start of a leg whose far end is traced, or null. Coupeville's
 * own approach is not reviewed, so only the water north of it is fixed.
 */
export const chartedExitFor = (from: string, to: string): readonly LonLat[] | null => {
  if (to === "coupeville" && from === "cornet_bay") return [...skagitBayToCornetBay].reverse();
  if (to === "coupeville" && from === "deception_pass") return [...skagitBayToPass].reverse();
  if (from === "anacortes" && northFromAnacortes.has(to)) return anacortesNorth;
  if (from === "la_conner" && northFromLaConner.has(to)) return laConnerPastSaddlebag;
  return laConnerExitFor(from, to);
};

/**
 * Published legs that get no line of their own, by sorted slugs. The search
 * takes the first straight over the shallows of Roberts Bank, for nearly the
 * same cost as the way round by the corridors, which is the one to draw.
 */
const roundByCorridor = new Set(["point_roberts|steveston"]);

export const followsCorridors = (from: string, to: string): boolean =>
  roundByCorridor.has([from, to].sort((left, right) => left.localeCompare(right)).join("|"));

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

// The raster and shoreline refinement can insert extra bends near shore.
// Find the offshore join by position, preserving it and the trace beyond.
// The caller skips wholly reviewed edges. With no destination this is a
// spur from the harbour to the corridor network.
export function chartedDeparture(slug: string, line: LonLat[], to?: string): LonLat[] {
  const join = (approach: readonly LonLat[], matches: (point: LonLat) => boolean) => {
    const port = line[0];
    const expected = approach[0];
    // Compare at the precision written to the mesh.
    if (!port || !expected || expected[0] !== Math.round(port[0] * 1e5) / 1e5 ||
        expected[1] !== Math.round(port[1] * 1e5) / 1e5) {
      throw new Error(`Recheck the charted approach to ${slug}: endpoint moved`);
    }
    const index = line.findIndex(matches);
    if (index < 1) {
      throw new Error(`No charted junction from ${slug} to ${to ?? "the corridor network"}`);
    }
    return [...approach, ...line.slice(index)];
  };

  // US5WA1HN. The spur must leave the marina through the gap south of
  // the breakwater before it turns north. The direct chord crosses land.
  if (slug === "blakely_island_marina" && !to) {
    return join([[-122.81462, 48.58569], [-122.81515, 48.58584], [-122.8165, 48.58588]],
      ([lon, lat]) => Math.round(lon * 1e5) === -12281683 && Math.round(lat * 1e5) === 4858631);
  }

  // US5WA1HL. Pass west of the 1.8 m area outside Orcas.
  if (slug === "orcas") {
    return join([[-122.94464, 48.59697], [-122.94565, 48.59682], [-122.94565, 48.59615]],
      ([lon, lat]) => lon >= -122.947 && lon <= -122.945 && lat > 48.592 && lat < 48.596);
  }

  // US5SEAGK. Westbound traces share the Illahee departure. The spur
  // and the two Lake Washington legs head south to the Ship Canal.
  if (slug === "shilshole" && to && to !== "carillon_point" && to !== "kirkland") {
    return join(shilsholeToIllahee.slice(0, 5),
      ([lon, lat]) => lon >= -122.43 && lon <= -122.4145 && lat >= 47.676 && lat <= 47.678);
  }

  // US5SEAOH. Stay on the reviewed La Conner approach until clear of
  // the flats. The spur has no intermediate vertex before Penn Cove.
  if (slug === "oak_harbor") {
    if (!to) {
      return join(oakHarborToSkagitBay.slice(0, 5),
        ([lon, lat]) => Math.abs(lon + 122.64191) < 0.00001 && Math.abs(lat - 48.23489) < 0.00001);
    }
    return join(oakHarborToSkagitBay.slice(0, 4),
      ([lon, lat]) => lon >= -122.645 && lon <= -122.639 && lat > 48.258 && lat < 48.268);
  }
  return line;
}

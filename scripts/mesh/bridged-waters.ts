import { stepKey } from "./deepen";
import { segmentDepths, type Depths } from "./depths";
import type { LonLat } from "./types";

/**
 * Waters where bridges decide the way, drawn from the charts instead of the
 * shoreline raster. The raster does not know bridges, so it led the Duwamish
 * lines over Harbor Island and the Lake Washington lines through the pontoons
 * of the floating bridges.
 */

/** Off the marina, in the dredged channel. The docks are just above the South Park Bridge. */
export const southParkMarina: LonLat = [-122.3119, 47.5282];
/** North of the West Waterway, in Elliott Bay. */
export const westWaterwayMouth: LonLat = [-122.36, 47.5905];

/**
 * US5SEAFL, US5SEAEL and US5SEAEM. The West Waterway, because low fixed
 * bridges close the East Waterway. Then the deepest part of each dredged reach,
 * through the opening span of each bridge.
 */
export const duwamishWaterway: readonly LonLat[] = [
  westWaterwayMouth,
  [-122.36, 47.5765],
  [-122.3584, 47.57484],
  [-122.3538, 47.57142],
  [-122.35215, 47.5702],
  [-122.3497, 47.5684],
  [-122.34, 47.55],
  [-122.3368, 47.54387],
  [-122.33486, 47.5425],
  [-122.3342, 47.54225],
  [-122.3264, 47.53669],
  [-122.32266, 47.5345],
  [-122.3143, 47.52956],
  [-122.3138, 47.52927],
  southParkMarina,
];

/**
 * Above First Avenue the best water is a strip 16 m wide with 9.5 ft or more,
 * narrower than a cell of `us-depths.json`, so the cells there take in the
 * drying banks. These are the least feet charted in the middle half of the
 * channel instead, by the segment of `duwamishWaterway`.
 */
const duwamishLeastFeet: Readonly<Record<number, number>> = { 9: 4.3, 10: 4.3, 11: 4.6, 12: 4.6, 13: 4.6 };

const leastFeetByStep = new Map(Object.entries(duwamishLeastFeet).map(([index, feet]) =>
  [stepKey(duwamishWaterway[Number(index)]!, duwamishWaterway[Number(index) + 1]!), feet]));

/** The charted depths of a line, with those of the narrow Duwamish reaches read from the chart itself. */
export const chartedDepths = (depths: Depths, line: readonly LonLat[]): ReturnType<typeof segmentDepths> => {
  const read = Object.fromEntries(line.slice(1).flatMap((to, index) => {
    const feet = leastFeetByStep.get(stepKey(line[index]!, to));
    return feet === undefined ? [] : [[index, [[feet, null, 1]]]];
  }));
  return Object.keys(read).length === 0 ? segmentDepths(depths, line) : { ...segmentDepths(depths, line), ...read };
};

/** Where the Union Bay stop is joined to the Ship Canal, and the stop itself. */
export const unionBay: readonly LonLat[] = [[-122.28948, 47.64722], [-122.28948, 47.64779]];

/**
 * US5SEAGK, US5SEAGL and US5SEAGM. The Lake Washington Ship Canal down the
 * middle of each dredged reach, from the large lock to Union Bay. The raster
 * lines cut over land from Lake Union to Portage Bay, and so missed the I-5
 * and University bridges.
 */
export const shipCanal: readonly LonLat[] = [
  [-122.39998, 47.66644],
  [-122.3984, 47.66603],
  [-122.3952, 47.66522],
  [-122.3935, 47.6647],
  [-122.39108, 47.6642],
  [-122.3856, 47.6625],
  [-122.3762, 47.6599],
  [-122.3705, 47.65832],
  [-122.36655, 47.65585],
  [-122.3603, 47.65248],
  [-122.34985, 47.64764],
  [-122.34845, 47.64694],
  [-122.3473, 47.6467],
  [-122.3405, 47.6436],
  [-122.3341, 47.6432],
  [-122.3303, 47.6455],
  [-122.3273, 47.65],
  [-122.3265, 47.6512],
  [-122.325, 47.6522],
  [-122.3238, 47.65285],
  [-122.32225, 47.65315],
  [-122.3205, 47.6528],
  [-122.3183, 47.652],
  [-122.3129, 47.64875],
  [-122.3104, 47.6475],
  [-122.30897, 47.6473],
  [-122.29959, 47.64727],
  unionBay[0]!,
  [-122.28299, 47.64704],
];

// Keep the south lake trace from #96. Re-tracing with updated depths
// moved its junction with the west channel away from the bridge exit.
export const southLake: readonly LonLat[] = [
  [-122.26595, 47.58811],
  [-122.26595, 47.5802],
  [-122.24778, 47.56727],
  [-122.23983, 47.55649],
  [-122.24664, 47.54499],
  [-122.25118, 47.52918],
  [-122.25005, 47.5263],
  [-122.20689, 47.5069],
  [-122.20461, 47.5069],
];

/**
 * US5SEAGM and US5SEAFM. Union Bay to the south lake by the west channel of
 * the 520 bridge, west of the pontoon cable buoys, and by the east end of the
 * I-90 bridge.
 */
const lakeWest: readonly LonLat[] = [
  [-122.28299, 47.64704],
  [-122.2768, 47.6463],
  [-122.275, 47.6448],
  [-122.275, 47.6433],
  [-122.2752, 47.6418],
  [-122.274, 47.6395],
  [-122.27, 47.633],
  [-122.264, 47.605],
  [-122.2568, 47.594],
  [-122.256, 47.5905],
  [-122.256, 47.588],
  [-122.259, 47.584],
  southLake[1]!,
];

/** US5SEAGN and US5SEAFN. By the east span of the 520 bridge and the East Channel, for taller boats. */
const lakeEast: readonly LonLat[] = [
  [-122.25005, 47.65063],
  [-122.244, 47.642],
  [-122.2433, 47.6384],
  [-122.246, 47.633],
  [-122.245, 47.615],
  [-122.233, 47.604],
  [-122.22, 47.596],
  [-122.211, 47.589],
  [-122.2046, 47.5812],
  [-122.2012, 47.5793],
  [-122.2004, 47.5783],
  [-122.199, 47.5765],
  [-122.203, 47.57],
  [-122.204, 47.555],
  [-122.2035, 47.54],
  [-122.211, 47.53],
  [-122.22, 47.518],
  [-122.20461, 47.5069],
];

export interface BridgedWater {
  readonly id: string;
  readonly name: string;
  readonly note: string;
  readonly obstructionIds: readonly string[];
  readonly line: readonly LonLat[];
}

export const BRIDGED_WATERS: readonly BridgedWater[] = [
  {
    id: "duwamish-waterway",
    name: "West Waterway and Duwamish Waterway",
    note: "Commercial harbour with four opening bridges. The First Avenue South and South Park bridges stay shut at weekday rush hours.",
    obstructionIds: [
      "west-seattle-bridge", "spokane-street-swing-bridge", "duwamish-rr-bridge",
      "first-avenue-south-bridge", "south-park-bridge",
    ],
    line: duwamishWaterway,
  },
  {
    id: "duwamish-elliott-bay",
    name: "Open water link",
    note: "Elliott Bay to the West Waterway.",
    obstructionIds: [],
    line: [[-122.36363, 47.60535], westWaterwayMouth],
  },
  {
    id: "lake-washington-west-bridges",
    name: "Lake Washington by the west side",
    note: "Under the west channel of the 520 bridge at 44 ft and the I-90 bridge at 29 ft.",
    obstructionIds: ["evergreen-point-bridge-west", "i-90-bridge"],
    line: lakeWest,
  },
  {
    id: "lake-washington-east-bridges",
    name: "Lake Washington by the East Channel",
    note: "Under the east span of the 520 bridge at 67 ft and the East Channel bridge at 71 ft.",
    obstructionIds: ["evergreen-point-bridge-east", "east-channel-bridge"],
    line: lakeEast,
  },
  {
    id: "lake-washington-west-approach",
    name: "Open water link",
    note: "The north lake to the west channel of the 520 bridge.",
    obstructionIds: [],
    line: [[-122.26936, 47.64416], [-122.2745, 47.6449], [-122.275, 47.6448]],
  },
  {
    id: "lake-washington-between-bridges",
    name: "Open water link",
    note: "Between the 520 and I-90 bridges.",
    obstructionIds: [],
    line: [[-122.27, 47.633], [-122.245, 47.615]],
  },
  {
    id: "lake-washington-south-mercer",
    name: "Open water link",
    note: "Round the south end of Mercer Island.",
    obstructionIds: [],
    line: [[-122.22, 47.518], [-122.23, 47.519], [-122.25005, 47.5263]],
  },
];

/**
 * What no line may cross: the pontoons of the floating bridges, the
 * shore either side of Harbor Island, and the land between Lake Union and Portage Bay.
 */
const BARRIERS: readonly (readonly [LonLat, LonLat])[] = [
  [[-122.2738, 47.6431], [-122.2442, 47.6386]],
  [[-122.2825, 47.5902], [-122.2589, 47.5897]],
  [[-122.2825, 47.5899], [-122.2566, 47.5893]],
  [[-122.3581, 47.588], [-122.345, 47.588]],
  [[-122.3459, 47.5895], [-122.3459, 47.574]],
  [[-122.3459, 47.571], [-122.34, 47.571]],
  [[-122.3235, 47.6519], [-122.3235, 47.64]],
];

const side = (from: LonLat, to: LonLat, point: LonLat) =>
  Math.sign((to[0] - from[0]) * (point[1] - from[1]) - (to[1] - from[1]) * (point[0] - from[0]));

export const crossesBarrier = (a: LonLat, b: LonLat): boolean => BARRIERS.some(([c, d]) =>
  side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b));

export const isClear = (line: readonly LonLat[]): boolean =>
  line.slice(1).every((to, index) => !crossesBarrier(line[index]!, to));

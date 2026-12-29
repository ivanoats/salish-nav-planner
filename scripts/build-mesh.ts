/**
 * Builds `public/data/salish-mesh.json`: a connected GeoJSON network of
 * deep-water corridors, tidal passes and marina entrance spurs for every
 * location in the dataset.
 *
 * The corridors are hand-chosen but not hand-traced. `scripts/mesh/
 * skeleton-*.ts` says which named waterways exist and roughly where each
 * one runs; the geometry comes from searching a raster of the OSM
 * shoreline, so a line in this file follows real water rather than a
 * recollection of it. Spurs are searched the same way, from each
 * harbour out to the nearest corridor.
 *
 * Run: npm run mesh:coastline && npm run mesh
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  buildWaterGrid,
  CELL_METRES,
  loadCoastlineWays,
  type Hazard,
  type InlandWater,
  type WaterGrid,
  type WaterPatch,
} from "./mesh/water-grid";
import {
  centreInChannel,
  routeThroughWater,
  routeToNearestTarget,
  snapToWater,
  stringPullThroughWater,
  type Cell,
} from "./mesh/router";
import { metresBetween, refineLines, Shoreline } from "./mesh/refine";
import { buildShoals, segmentPenalties, withShoals, type Shoals } from "./mesh/shoals";
import type { CorridorSpec, LonLat } from "./mesh/types";
import { chartedExitFor, reviewedEdgeFor, reviewedHarbourEdge, snapHarbourToWater } from "./mesh/harbour";
import { deceptionWestJoin } from "./mesh/deception-west";
import { portTownsendCanal } from "./mesh/port-townsend-canal";
import { laConnerExits, skagitBay } from "./mesh/swinomish";
import { PUGET_CORRIDORS } from "./mesh/skeleton-puget";
import { SAN_JUAN_CORRIDORS } from "./mesh/skeleton-sanjuans";
import { GEORGIA_CORRIDORS } from "./mesh/skeleton-georgia";
import { NORTH_CORRIDORS } from "./mesh/skeleton-north";

const DATA_DIR = join(process.cwd(), "public", "data");
const CACHE_DIR = join(process.cwd(), "data", "coastline");
const INLAND_DIR = join(CACHE_DIR, "inland");
const SHOALS_PATH = join(process.cwd(), "data", "nonna-canada-bc", "shoals.json");
const OUT_PATH = join(DATA_DIR, "salish-mesh.json");

const SPECS: readonly CorridorSpec[] = [
  ...PUGET_CORRIDORS,
  ...SAN_JUAN_CORRIDORS,
  ...GEORGIA_CORRIDORS,
  ...NORTH_CORRIDORS,
];

/** Open water the flood starts from. Everything reachable is navigable. */
const SEEDS: readonly LonLat[] = [
  [-126.0, 47.5], // Pacific, off the Washington coast
  [-124.5, 48.35], // Strait of Juan de Fuca
  [-130.5, 53.4], // Hecate Strait
  [-128.5, 51.0], // Queen Charlotte Sound
  // Extra seeds so a clipped MESH_REGION run still has open water in it.
  // All are on the same body of water as the others, so they change
  // nothing in a full run.
  [-122.44, 47.65], // mid Puget Sound
  [-124.0, 49.5], // Strait of Georgia
  [-126.0, 50.45], // Johnstone Strait
  [-127.3, 50.75], // Queen Charlotte Strait
];

/**
 * Points well inland, checked after the flood. They are the tripwire for
 * a hole in the shoreline barrier, which otherwise produces a build that
 * succeeds at everything except being true.
 */
const MUST_BE_DRY: readonly LonLat[] = [
  [-123.4, 47.8], // Olympic Mountains
  [-121.95, 48.5], // North Cascades
  [-122.6, 47.45], // Kitsap Peninsula, inland of Dyes Inlet
  [-126.5, 49.9], // central Vancouver Island
  [-122.3, 49.2], // Fraser Valley
  [-126.0, 53.0], // BC interior
  [-129.5, 54.0], // Coast Mountains behind Prince Rupert
];

/**
 * Dangers in NOAA ENC cells that the coastline does not draw, so a traced line
 * would run over them. Only those found by a chart review are listed.
 */
const HAZARDS: readonly Hazard[] = [
  // US5SEAKH. Rocks, some drying, spread about 200 m each way from here.
  { name: "Colvos Rocks", at: [-122.669, 47.9503], radiusMetres: 380 },
  // US5SEAMG. Charted as dangerous, with no depth given.
  { name: "Wreck in Port Townsend Bay", at: [-122.75835, 48.09167], radiusMetres: 200 },
];

const INLAND: readonly InlandWater[] = [
  { name: "Lake Washington", seed: [-122.25, 47.6] },
  { name: "Lake Union", seed: [-122.335, 47.64] },
  { name: "Salmon Bay", seed: [-122.383, 47.66] },
  { name: "Portage Bay", seed: [-122.317, 47.649] },
  { name: "Union Bay", seed: [-122.279, 47.647] },
  { name: "Duwamish Waterway", seed: [-122.336, 47.545] },
];

/**
 * Harbours in water the coastline leaves out. It closes across the mouth of
 * the Fraser, so Steveston's Cannery Channel reads as land at 10 m and the
 * search would end in a dock basin on the wrong side of the wharves.
 */
const BEHIND_COASTLINE: ReadonlySet<string> = new Set(["steveston"]);

/**
 * Channels narrower than one 80 m cell, which the shoreline raster
 * closes. Each is a real, marked, navigable cut — the raster simply
 * cannot resolve it.
 */
const PATCHES: readonly WaterPatch[] = [
  {
    name: "Ballard Locks and the Fremont Cut",
    widthCells: 1,
    path: [
      [-122.4085, 47.6705],
      [-122.3995, 47.6659],
      [-122.3925, 47.6647],
      [-122.3855, 47.6633],
      [-122.3767, 47.6597],
      [-122.3685, 47.6565],
      [-122.3605, 47.6512],
      [-122.3497, 47.6486],
      [-122.3455, 47.6478],
    ],
  },
  {
    name: "Montlake Cut",
    widthCells: 1,
    path: [
      [-122.3245, 47.6478],
      [-122.3145, 47.6469],
      [-122.3047, 47.6469],
      [-122.2955, 47.6465],
    ],
  },
  {
    name: "Duwamish Waterway",
    widthCells: 1,
    // The coastline layer stops at the river mouth; the dredged federal
    // channel above it carries a marina in the dataset.
    path: [
      [-122.3585, 47.5915],
      [-122.3505, 47.5825],
      [-122.3435, 47.5735],
      [-122.3396, 47.5645],
      [-122.3372, 47.5555],
      [-122.3335, 47.5465],
      [-122.3295, 47.538],
    ],
  },
  {
    // This and the three entrances below were searched at 10 m through
    // the OSM coastline.
    name: "Dodd Narrows",
    widthCells: 1,
    path: [
      [-123.806, 49.1279],
      [-123.8122, 49.1317],
      [-123.81728, 49.13484],
      [-123.81893, 49.13709],
      [-123.824, 49.1402],
    ],
  },
  {
    // Opens west to Sutil Channel. Without it the inlet was entered over the
    // neck from Squirrel Cove.
    name: "Von Donop Inlet",
    widthCells: 1,
    path: [
      [-124.94569, 50.14161],
      [-124.95032, 50.14565],
      [-124.95509, 50.15104],
      [-124.95593, 50.15697],
      [-124.95691, 50.16227],
      [-124.95901, 50.16757],
      [-124.96462, 50.17278],
      [-124.97023, 50.17619],
      [-124.98145, 50.18311],
    ],
  },
  {
    name: "Squirrel Cove entrance",
    widthCells: 1,
    path: [
      [-124.91918, 50.14113],
      [-124.92268, 50.13646],
      [-124.9238, 50.13197],
      [-124.92072, 50.13089],
      [-124.91596, 50.12604],
    ],
  },
  {
    name: "Grace Harbour entrance",
    widthCells: 1,
    path: [
      [-124.74562, 50.05347],
      [-124.74576, 50.0496],
      [-124.74995, 50.04781],
      [-124.75289, 50.04547],
      [-124.75709, 50.04251],
      [-124.75961, 50.04035],
      [-124.76619, 50.04116],
    ],
  },
  {
    name: "Malibu Rapids",
    widthCells: 1,
    path: [
      [-123.8552, 50.1605],
      [-123.8502, 50.1642],
      [-123.8435, 50.1688],
    ],
  },
];

interface LocationRecord {
  slug: string;
  name: string;
  region: "US" | "CA";
  lon: number;
  lat: number;
  requireWaterCell?: boolean;
}

const readJson = <T>(fileName: string): T =>
  JSON.parse(readFileSync(join(DATA_DIR, fileName), "utf8")) as T;

const loadLocations = (): LocationRecord[] => {
  const geojson = readJson<{
    features: {
      geometry: { coordinates: [number, number] };
      properties: { slug: string; name: string; region: "US" | "CA" };
    }[];
  }>("locations.geojson");
  const fixes = readJson<LocationRecord[]>("location-fixes.json");

  const bySlug = new Map<string, LocationRecord>();
  for (const feature of geojson.features) {
    bySlug.set(feature.properties.slug, {
      slug: feature.properties.slug,
      name: feature.properties.name,
      region: feature.properties.region,
      lon: feature.geometry.coordinates[0],
      lat: feature.geometry.coordinates[1],
    });
  }
  // Keep mesh endpoints at the same corrected positions the app uses.
  for (const fix of fixes) {
    const existing = bySlug.get(fix.slug);
    bySlug.set(fix.slug, {
      ...fix,
      name: existing?.name ?? fix.name,
      region: existing?.region ?? fix.region,
    });
  }
  return [...bySlug.values()];
};

const EARTH_RADIUS_NM = 3440.065;
const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

const haversineNm = (a: LonLat, b: LonLat): number => {
  const dLat = toRadians(b[1] - a[1]);
  const dLon = toRadians(b[0] - a[0]);
  const halfChord =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(a[1])) * Math.cos(toRadians(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_NM * Math.asin(Math.min(1, Math.sqrt(halfChord)));
};

const lengthNm = (line: readonly LonLat[]): number => {
  let total = 0;
  for (let segment = 0; segment + 1 < line.length; segment++) {
    total += haversineNm(line[segment] as LonLat, line[segment + 1] as LonLat);
  }
  return total;
};

const round = (value: number) => Math.round(value * 1e5) / 1e5;

interface ChartedChannel {
  readonly id: string;
  readonly name: string;
  readonly zone: string;
  readonly note: string;
  readonly obstructionIds: readonly string[];
  readonly line: readonly LonLat[];
  /** Corridors this channel joins, which then need no link of their own. */
  readonly joins?: readonly [first: string, last: string];
  /**
   * What the first and last points are called in the build's warnings. Null
   * when that end is already a point on another charted channel.
   */
  readonly ends: readonly [first: string | null, last: string];
  /** Set when the channel is not itself a timed pass. */
  readonly untimed?: true;
}

/**
 * Channels the raster cannot follow, mostly cuts narrower than a cell. They are charted, not traced, so each is
 * emitted as it stands and its two ends are joined to the network like
 * harbours. Each id is also the id of its pass, unless untimed. La Conner is a
 * vertex on Swinomish Channel, so La Conner needs no spur of its own. Skagit Bay
 * is wide enough, but the raster sees the flats beside its channel as water.
 */
const CHARTED: readonly ChartedChannel[] = [
  {
    id: "swinomish-channel",
    name: "Swinomish Channel",
    zone: "north-sound",
    note: "Dredged cut past La Conner joining Skagit Bay to Padilla Bay. 75 ft at the Rainbow Bridge, 71 ft at Highway 20, and it shoals at the south entrance.",
    obstructionIds: ["rainbow-bridge", "swinomish-highway-20", "swinomish-rr-bridge"],
    line: [...[...laConnerExits.north].reverse(), ...laConnerExits.south.slice(1)],
    ends: ["swinomish-north", "swinomish-south"],
  },
  {
    id: "port-townsend-canal",
    name: "Port Townsend Canal",
    zone: "admiralty",
    note: "The short cut from Port Townsend Bay to Oak Bay and Hood Canal. Fixed 58 ft span — tall rigs go round Marrowstone instead.",
    obstructionIds: ["port-townsend-canal"],
    line: portTownsendCanal,
    joins: ["port-townsend-bay", "oak-bay"],
    ends: ["port-townsend-canal-north", "port-townsend-canal-south"],
  },
  {
    id: "skagit-bay",
    name: "Skagit Bay",
    zone: "north-sound",
    note: "Shoal and shifting off the Skagit flats; the marked channel along the Whidbey shore is the only reliable water.",
    obstructionIds: [],
    line: skagitBay,
    // The south end is the south end of the Swinomish line.
    ends: [null, "skagit-bay-north"],
    untimed: true,
  },
];
const CHARTED_IDS: ReadonlySet<string> = new Set(CHARTED.map(({ id }) => id));

const joinedByChart = (left: string, right: string): boolean =>
  CHARTED.some(({ joins }) => joins?.includes(left) && joins.includes(right));

const CHARTED_ENDS: readonly LocationRecord[] = CHARTED.flatMap(({ line, ends: [first, last] }) =>
  [[first, line[0]], [last, line.at(-1)]].flatMap(([slug, end]) => {
    if (slug === null) return [];
    const [lon, lat] = end as LonLat;
    return { slug: slug as string, name: slug as string, region: "US" as const, lon, lat, requireWaterCell: true };
  })
);

/** A join only works on exact vertices, so fail if a rebuild has moved one. */
const requireSharedVertices = (id: string, join: readonly LonLat[], edges: readonly BuiltEdge[]) => {
  const vertices = new Set(edges.flatMap(({ line }) => line.map(([lon, lat]) => `${round(lon)},${round(lat)}`)));
  const missing = join.filter(([lon, lat]) => !vertices.has(`${lon},${lat}`));
  if (missing.length > 0) throw new Error(`${id}: no line passes through ${missing.join(" or ")}`);
};

interface BuiltCorridor {
  readonly spec: CorridorSpec;
  /** Every cell the track passes through, before simplification. */
  cells: Cell[];
  /** Indices into `cells` where another feature joins. */
  readonly junctions: Set<number>;
  readonly passIds: Set<string>;
  readonly obstructionIds: Set<string>;
}

const cellToLonLat = (grid: WaterGrid, cell: Cell): LonLat => [
  grid.lon(cell.col),
  grid.lat(cell.row),
];

/** Longest published leg to trace its own geometry for. */
const EDGE_CAP_NM = 25;

/** How far a straightened leg may wander from the traced track, in cells. */
const MAX_DEVIATION_CELLS = 3;

/**
 * Cuts out any stretch where a track revisits a cell it has already
 * been through.
 *
 * Joining a corridor to its parent can double the line back on itself:
 * the join runs from the nearest point on the parent to this corridor's
 * first control point, and if that control point sits behind the join,
 * the result runs out and back again. Length is taken from this geometry,
 * so a line that retraces itself does not just look wrong — it reports a
 * passage as longer than it is.
 */
const removeLoops = (cells: readonly Cell[], cols: number): Cell[] => {
  const out: Cell[] = [];
  const seenAt = new Map<number, number>();
  for (const cell of cells) {
    const index = cell.row * cols + cell.col;
    const earlier = seenAt.get(index);
    if (earlier !== undefined) {
      for (let back = out.length - 1; back > earlier; back--) {
        const dropped = out[back] as Cell;
        seenAt.delete(dropped.row * cols + dropped.col);
      }
      out.length = earlier + 1;
      continue;
    }
    seenAt.set(index, out.length);
    out.push(cell);
  }
  return out;
};

/** Corridors must be built after whatever they branch from. */
const orderByDependency = (specs: readonly CorridorSpec[]): CorridorSpec[] => {
  const bySpec = new Map(specs.map((spec) => [spec.id, spec] as const));
  const ordered: CorridorSpec[] = [];
  const state = new Map<string, "visiting" | "done">();

  const visit = (spec: CorridorSpec) => {
    const seen = state.get(spec.id);
    if (seen === "done") return;
    if (seen === "visiting") throw new Error(`corridor dependency cycle at ${spec.id}`);
    state.set(spec.id, "visiting");
    for (const parentId of [spec.startsOn, spec.endsOn]) {
      if (parentId === undefined) continue;
      const parent = bySpec.get(parentId);
      if (parent === undefined) {
        throw new Error(`${spec.id} references unknown corridor ${parentId}`);
      }
      visit(parent);
    }
    state.set(spec.id, "done");
    ordered.push(spec);
  };

  for (const spec of specs) visit(spec);
  return ordered;
};

/**
 * Straightens a traced corridor without losing the vertices other
 * features are joined at — every junction stays an exact shared point,
 * so the mesh remains a graph rather than a pile of crossing lines.
 */
const dressCorridor = (
  grid: WaterGrid,
  cells: readonly Cell[],
  junctions: ReadonlySet<number>
): LonLat[] => {
  const cuts = [...new Set([0, cells.length - 1, ...junctions])]
    .filter((index) => index >= 0 && index < cells.length)
    .sort((left, right) => left - right);

  const out: LonLat[] = [];
  for (let cut = 0; cut + 1 < cuts.length; cut++) {
    const piece = stringPullThroughWater(
      grid,
      cells.slice(cuts[cut] as number, (cuts[cut + 1] as number) + 1),
      MAX_DEVIATION_CELLS
    );
    for (const cell of piece) {
      const point = cellToLonLat(grid, cell);
      const last = out.at(-1);
      if (last?.[0] === point[0] && last[1] === point[1]) continue;
      out.push(point);
    }
  }
  return out.length >= 2 ? out : cells.map((cell) => cellToLonLat(grid, cell));
};

/** One harbour's traced approach, from the network in to the harbour. */
interface BuiltSpur {
  readonly location: LocationRecord;
  readonly corridorId: string;
  line: LonLat[];
  /** Length of the final straight run to the published position. */
  harbourLegMetres: number;
}

interface Marker {
  readonly id: string;
  readonly lon: number;
  readonly lat: number;
}

/** Attaches passes and bridges to the corridor whose track runs past them. */
const attachMarkers = (
  grid: WaterGrid,
  corridors: readonly BuiltCorridor[],
  markers: readonly Marker[],
  withinNm: number,
  onMatch: (corridor: BuiltCorridor, id: string) => void
): Map<string, string> => {
  const owner = new Map<string, string>();
  for (const marker of markers) {
    let bestCorridor: BuiltCorridor | null = null;
    let bestNm = withinNm;
    for (const corridor of corridors) {
      for (const cell of corridor.cells) {
        const distance = haversineNm([marker.lon, marker.lat], cellToLonLat(grid, cell));
        if (distance < bestNm) {
          bestNm = distance;
          bestCorridor = corridor;
        }
      }
    }
    if (bestCorridor === null) continue;
    onMatch(bestCorridor, marker.id);
    owner.set(marker.id, bestCorridor.spec.id);
  }
  return owner;
};

/** Union-find over shared vertices, to prove the mesh is one network. */
const countComponents = (lines: readonly (readonly LonLat[])[]) => {
  const parent = new Map<string, string>();
  const key = (point: LonLat) => `${point[0]},${point[1]}`;
  const find = (a: string): string => {
    let root = a;
    while ((parent.get(root) ?? root) !== root) root = parent.get(root) as string;
    let walk = a;
    while (walk !== root) {
      const next = parent.get(walk) as string;
      parent.set(walk, root);
      walk = next;
    }
    return root;
  };
  const union = (a: string, b: string) => {
    parent.set(find(a), find(b));
  };

  for (const line of lines) {
    for (const point of line) if (!parent.has(key(point))) parent.set(key(point), key(point));
    for (let segment = 0; segment + 1 < line.length; segment++) {
      union(key(line[segment] as LonLat), key(line[segment + 1] as LonLat));
    }
  }

  const sizes = new Map<string, number>();
  for (const node of parent.keys()) {
    const root = find(node);
    sizes.set(root, (sizes.get(root) ?? 0) + 1);
  }
  return [...sizes.values()].sort((larger, smaller) => smaller - larger);
};

/**
 * Joins corridors that pass close to one another but were never
 * declared as connected.
 *
 * A skeleton written as "this branches off that" produces a tree, and a
 * tree is the wrong shape for water. Where two channels run within sight
 * of each other the graph has to know it, or a route between them takes
 * the long way round: Port Ludlow sits off Admiralty Inlet, but with the
 * Port Townsend Canal joined at its northern end only, reaching it meant
 * running up the inlet, through the canal and back down — 47 nm for a
 * leg the tables put at 23.5.
 *
 * The link itself is traced through water like everything else, so this
 * adds no geometry that a boat could not follow.
 */
const linkNearbyCorridors = (
  grid: WaterGrid,
  built: ReadonlyMap<string, BuiltCorridor>,
  warnings: string[],
  log: (message: string) => void
): { readonly id: string; readonly cells: Cell[] }[] => {
  /** How far apart two corridors may be and still be worth joining. */
  const GAP_LIMIT_CELLS = Math.round((3 * 1852) / CELL_METRES);
  /** Sampling stride: a link 100 m off the ideal spot costs nothing. */
  const STRIDE = 4;

  interface Sampled {
    readonly id: string;
    readonly cells: Cell[];
    readonly minCol: number;
    readonly maxCol: number;
    readonly minRow: number;
    readonly maxRow: number;
  }

  const sampled: Sampled[] = [];
  for (const corridor of built.values()) {
    const cells: Cell[] = [];
    for (let at = 0; at < corridor.cells.length; at += STRIDE) {
      cells.push(corridor.cells[at] as Cell);
    }
    if (cells.length === 0) continue;
    sampled.push({
      id: corridor.spec.id,
      cells,
      minCol: Math.min(...cells.map((cell) => cell.col)),
      maxCol: Math.max(...cells.map((cell) => cell.col)),
      minRow: Math.min(...cells.map((cell) => cell.row)),
      maxRow: Math.max(...cells.map((cell) => cell.row)),
    });
  }

  const apart = (left: Sampled, right: Sampled) =>
    Math.max(0, Math.max(left.minCol - right.maxCol, right.minCol - left.maxCol)) >
      GAP_LIMIT_CELLS ||
    Math.max(0, Math.max(left.minRow - right.maxRow, right.minRow - left.maxRow)) >
      GAP_LIMIT_CELLS;

  const links: { id: string; cells: Cell[] }[] = [];
  let considered = 0;

  for (let first = 0; first < sampled.length; first++) {
    for (let second = first + 1; second < sampled.length; second++) {
      const left = sampled[first] as Sampled;
      const right = sampled[second] as Sampled;
      // Bounding boxes settle almost every pair without touching a cell.
      if (apart(left, right) || joinedByChart(left.id, right.id)) continue;
      considered++;

      let bestGap = Number.POSITIVE_INFINITY;
      let from: Cell | null = null;
      let to: Cell | null = null;
      for (const leftCell of left.cells) {
        for (const rightCell of right.cells) {
          const gap = Math.hypot(leftCell.col - rightCell.col, leftCell.row - rightCell.row);
          if (gap < bestGap) {
            bestGap = gap;
            from = leftCell;
            to = rightCell;
          }
        }
      }
      // Already touching: the declared join covers it.
      if (from === null || to === null || bestGap <= 2 || bestGap > GAP_LIMIT_CELLS) continue;

      const parent = built.get(left.id);
      const child = built.get(right.id);
      if (parent === undefined || child === undefined) continue;

      const line = routeThroughWater(grid, from, to, { margin: 200 });
      if (line === null) {
        warnings.push(`link ${left.id} <-> ${right.id}: no water route between them`);
        continue;
      }
      parent.junctions.add(parent.cells.findIndex((cell) => cell.col === from.col && cell.row === from.row));
      child.junctions.add(child.cells.findIndex((cell) => cell.col === to.col && cell.row === to.row));
      links.push({ id: `link-${left.id}-${right.id}`, cells: line });
    }
  }

  log(`  ${considered} corridor pairs within reach, ${links.length} links added`);
  return links;
};

/** One published harbour-to-harbour leg, traced through water. */
interface BuiltEdge {
  readonly reviewed?: true;
  readonly from: string;
  readonly to: string;
  readonly publishedNm: number;
  line: LonLat[];
  /** Vertices at each end that follow a charted channel and must not move. */
  readonly charted?: readonly [number, number];
}

const isUsOnly = (...ends: readonly LocationRecord[]) => ends.every(({ region }) => region === "US");

/** The depths are Canadian. A line between US harbours keeps to the shoreline alone. */
const waterFor = (grid: WaterGrid, ...ends: readonly LocationRecord[]): WaterGrid =>
  isUsOnly(...ends) ? { ...grid, shoal: undefined } : grid;

function harbourPairs(
  harbourCells: ReadonlyMap<string, Cell>,
  locations: ReadonlyMap<string, LocationRecord>
) {
  const published = readJson<{ from: string; to: string; nm: number }[]>("edges.json");

  const usable = (slug: string) => locations.has(slug) && (slug === "la_conner" || harbourCells.has(slug));

  // One entry per unordered pair, keeping the shorter published figure
  // where the two directions disagree.
  const pairs = new Map<string, { from: string; to: string; nm: number }>();
  for (const edge of published) {
    if (!usable(edge.from) || !usable(edge.to)) continue;
    if (!Number.isFinite(edge.nm) || edge.nm <= 0) continue;
    if (edge.nm > EDGE_CAP_NM && !reviewedEdgeFor(edge.from, edge.to)) continue;
    const key = [edge.from, edge.to].sort((left, right) => left.localeCompare(right)).join("|");
    const seen = pairs.get(key);
    if (seen === undefined || edge.nm < seen.nm) {
      pairs.set(key, { from: edge.from, to: edge.to, nm: edge.nm });
    }
  }
  return pairs;
}

/**
 * Traces the short legs nwcruising.net publishes a distance for.
 *
 * The named corridors describe the water a navigator would name; they do
 * not, on their own, say which harbours are a morning apart. That is what
 * the distance tables are for, and without it the network comes out as a
 * tree — Port McNeill and Sointula sit four miles apart across Broughton
 * Strait and were thirty apart over the mesh, because no corridor runs
 * between them.
 *
 * Only the short legs are traced. Local connectivity is what the mesh
 * lacks, and once it is there a long passage composes from short ones
 * without needing its own line.
 */
const traceHarbourEdges = (
  grid: WaterGrid,
  locations: readonly LocationRecord[],
  harbourCells: ReadonlyMap<string, Cell>,
  warnings: string[],
  log: (message: string) => void
): BuiltEdge[] => {
  const bySlug = new Map(locations.map((location) => [location.slug, location] as const));
  const pairs = harbourPairs(harbourCells, bySlug);
  log(`\ntracing ${pairs.size} published legs (reviewed or up to ${EDGE_CAP_NM} nm)`);

  const edges: BuiltEdge[] = [];
  let failed = 0;
  for (const pair of pairs.values()) {
    const from = bySlug.get(pair.from) as LocationRecord;
    const to = bySlug.get(pair.to) as LocationRecord;
    const reviewed = reviewedHarbourEdge(from, to);
    if (reviewed !== null) {
      edges.push({ from: pair.from, to: pair.to, publishedNm: pair.nm, line: reviewed, reviewed: true });
      continue;
    }
    // Some legs follow a charted channel to its end, and only the water
    // beyond that is traced.
    const leaving = chartedExitFor(pair.from, pair.to);
    const arriving = chartedExitFor(pair.to, pair.from);
    const cellFor = (slug: string, exit: readonly LonLat[] | null): Cell | null => {
      const end = exit?.at(-1);
      return end === undefined
        ? (harbourCells.get(slug) as Cell)
        : snapToWater(grid, end[0], end[1], { maxCells: 0 });
    };
    const start = cellFor(pair.from, leaving);
    const finish = cellFor(pair.to, arriving);
    const water = waterFor(grid, from, to);
    const path = start === null || finish === null ? null : routeThroughWater(water, start, finish);
    if (path === null) {
      failed++;
      warnings.push(`edge ${pair.from} -> ${pair.to}: no water route`);
      continue;
    }
    const line = stringPullThroughWater(water, path, MAX_DEVIATION_CELLS).map((cell) =>
      cellToLonLat(grid, cell)
    );
    // Terminate on the published positions, which are the harbour nodes
    // the spurs also end on, so the graph joins up without any snapping.
    edges.push({
      from: pair.from,
      to: pair.to,
      publishedNm: pair.nm,
      line: [
        ...(leaving ?? [[from.lon, from.lat] as const]),
        ...line,
        ...[...(arriving ?? [[to.lon, to.lat] as const])].reverse(),
      ],
      charted: [leaving?.length ?? 0, arriving?.length ?? 0],
    });
  }
  log(`  ${edges.length} traced, ${failed} with no water route`);
  return edges;
};

const main = () => {
  const log = (message: string) => console.log(message);
  const started = Date.now();

  const locations = loadLocations();
  log(`${locations.length} locations`);

  const shoals = buildShoals(SHOALS_PATH, process.env.MESH_WITHOUT_DEPTHS === "1");
  log(`${shoals?.cells.size ?? 0} shallow cells to route around`);
  const base = buildWaterGrid({
    cacheDir: CACHE_DIR, inlandDir: INLAND_DIR, seeds: SEEDS, inland: INLAND,
    patches: PATCHES, hazards: HAZARDS, mustBeDry: MUST_BE_DRY, log,
  });
  const shoreline = new Shoreline(loadCoastlineWays(CACHE_DIR));
  const trace = (depths: Shoals | null) =>
    traceNetwork(withShoals(base, depths), depths, locations, shoreline, log);

  const { collection, warnings } = trace(shoals);
  const byId = new Map<string, readonly LonLat[]>();
  for (const { properties, geometry } of collection.features) {
    if (geometry.type !== "LineString") continue;
    byId.set(properties.id, geometry.coordinates);
    if (shoals && !properties.reviewed && !CHARTED_IDS.has(properties.id)) {
      properties.segmentPenalties = segmentPenalties(shoals, geometry.coordinates);
    }
  }
  // A US trip must not shortcut via another country's harbour entrances.
  // Keep the shoreline search's own junctions and order, referencing identical
  // lines by ID. A depth-aware build can add or remove corridor links.
  const canadian = new Set(locations.filter(l => l.region === "CA").map(l => l.slug));
  const shorelineLines: (string | readonly LonLat[])[] = [];
  const plain = shoals ? trace(null).collection : collection;
  for (const { properties, geometry } of plain.features) {
    if (geometry.type !== "LineString") continue;
    if ([properties.slug, properties.from, properties.to].some(
      slug => typeof slug === "string" && canadian.has(slug)
    )) continue;
    const same = JSON.stringify(byId.get(properties.id)) === JSON.stringify(geometry.coordinates);
    shorelineLines.push(same ? properties.id : geometry.coordinates);
  }
  const encoded = JSON.stringify({ ...collection, shorelineLines });
  writeFileSync(OUT_PATH, encoded);
  writeFileSync(
    join(process.cwd(), "scripts", "mesh", ".build-warnings.txt"),
    `${warnings.join("\n")}\n`
  );

  log(`\n${warnings.length} warnings (scripts/mesh/.build-warnings.txt)`);
  for (const warning of warnings.slice(0, 60)) log(`  ! ${warning}`);
  const megabytes = (encoded.length / 1e6).toFixed(2);
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  log(
    `\nwrote ${OUT_PATH} — ${collection.features.length} features, ${megabytes} MB, ${seconds}s`
  );
};

function traceNetwork(
  grid: WaterGrid, shoals: Shoals | null, locations: ReturnType<typeof loadLocations>,
  shoreline: Shoreline, log: (message: string) => void
) {
  const warnings: string[] = [];
  const built = new Map<string, BuiltCorridor>();

  const nearestOnCorridor = (corridor: BuiltCorridor, target: Cell) => {
    let bestIndex = 0;
    let best = Number.POSITIVE_INFINITY;
    for (let position = 0; position < corridor.cells.length; position++) {
      const cell = corridor.cells[position] as Cell;
      const distance = (cell.col - target.col) ** 2 + (cell.row - target.row) ** 2;
      if (distance < best) {
        best = distance;
        bestIndex = position;
      }
    }
    return { index: bestIndex, cell: corridor.cells[bestIndex] as Cell };
  };

  /** The mid-channel cells a corridor's hand-placed points land on. */
  const controlsFor = (spec: CorridorSpec): Cell[] => {
    const controls: Cell[] = [];
    for (const point of spec.path) {
      const landed = snapToWater(grid, point[0], point[1], { maxCells: 70, wantClearance: 2 });
      if (landed === null) {
        warnings.push(`${spec.id}: control point ${point.join(",")} is nowhere near water`);
        continue;
      }
      // Warn on how far the point was from *any* water, not on how far
      // it then walked to mid-channel: the first is my mistake, the
      // second is the builder doing its job.
      const offWater = haversineNm(point, cellToLonLat(grid, landed)) * 1852;
      const centred = centreInChannel(grid, landed, 12);
      if (offWater > 500) {
        const [lon, lat] = cellToLonLat(grid, centred);
        // The suggestion is the mid-channel cell the builder actually
        // used, so a warning can be closed by pasting it back — after
        // checking on a chart that it is the intended channel and not
        // the next inlet over.
        warnings.push(
          `${spec.id}: control point [${point[0]}, ${point[1]}] is ${Math.round(offWater)} m ` +
            `from any water — mid-channel is [${round(lon)}, ${round(lat)}]`
        );
      }
      controls.push(centred);
    }
    return controls;
  };

  /** The water route through every control point, or null where one has none. */
  const traceBetween = (spec: CorridorSpec, controls: readonly Cell[]): Cell[] | null => {
    const cells: Cell[] = [];
    for (let leg = 0; leg + 1 < controls.length; leg++) {
      const segment = routeThroughWater(grid, controls[leg] as Cell, controls[leg + 1] as Cell);
      if (segment === null) {
        warnings.push(`${spec.id}: no water route between control points ${leg} and ${leg + 1}`);
        return null;
      }
      for (const cell of segment) {
        const last = cells.at(-1);
        if (last?.col !== cell.col || last.row !== cell.row) cells.push(cell);
      }
    }
    return cells;
  };

  log(`\ntracing ${SPECS.length} corridors through the water raster`);
  /** Traces each corridor, joined to whatever it branches from. */
  const traceCorridors = () => {
    for (const spec of orderByDependency(SPECS)) {
      const controls = controlsFor(spec);
      if (controls.length < 2) {
        warnings.push(`${spec.id}: fewer than two usable control points, skipped`);
        continue;
      }

      const traced = traceBetween(spec, controls);
      if (traced === null || traced.length < 2) continue;
      let cells = traced;

      // Join to whatever this corridor branches from, so the two share an
      // exact vertex instead of merely passing close to one another.
      const attach = (parentId: string | undefined, atStart: boolean) => {
        if (parentId === undefined) return;
        const parent = built.get(parentId);
        if (parent === undefined) {
          warnings.push(`${spec.id}: parent ${parentId} was not built`);
          return;
        }
        const own = (atStart ? cells[0] : cells.at(-1)) as Cell;
        const { index, cell } = nearestOnCorridor(parent, own);
        // link runs parent -> own.
        const link = routeThroughWater(grid, cell, own, { margin: 300 });
        if (link === null) {
          warnings.push(`${spec.id}: could not trace a join to ${parentId}`);
          return;
        }
        parent.junctions.add(index);
        if (atStart) {
          cells = [...link.slice(0, -1), ...cells];
        } else {
          for (let step = link.length - 2; step >= 0; step--) cells.push(link[step] as Cell);
        }
      };
      attach(spec.startsOn, true);
      attach(spec.endsOn, false);
      const trimmed = removeLoops(cells, grid.cols);
      if (trimmed.length < cells.length) {
        warnings.push(
          `${spec.id}: trimmed ${cells.length - trimmed.length} cells where the track doubled back`
        );
      }
      cells = trimmed;

      built.set(spec.id, {
        spec,
        cells,
        junctions: new Set<number>([0, cells.length - 1]),
        passIds: new Set(spec.passId === undefined ? [] : [spec.passId]),
        obstructionIds: new Set(spec.obstructionIds ?? []),
      });
      log(`  ${spec.id.padEnd(28)} ${String(cells.length).padStart(6)} cells`);
    }
  };
  traceCorridors();

  log("\njoining corridors that run close to one another");
  for (const link of linkNearbyCorridors(grid, built, warnings, log)) {
    built.set(link.id, {
      spec: {
        id: link.id,
        name: "Open water link",
        corridorClass: "secondary",
        note: "Generated: open water joining two named channels that pass close by.",
        path: [],
      },
      cells: link.cells,
      junctions: new Set<number>([0, link.cells.length - 1]),
      passIds: new Set<string>(),
      obstructionIds: new Set<string>(),
    });
  }


  // Spurs: every harbour finds its own way out to the network.
  const owner = new Map<number, string>();
  const ownerIndex = new Map<number, number>();
  for (const corridor of built.values()) {
    for (let position = 0; position < corridor.cells.length; position++) {
      const cell = corridor.cells[position] as Cell;
      const index = cell.row * grid.cols + cell.col;
      if (!owner.has(index)) {
        owner.set(index, corridor.spec.id);
        ownerIndex.set(index, position);
      }
    }
  }

  const spurs: BuiltSpur[] = [];
    const harbourCells = new Map<string, Cell>();
  const regional = Boolean(process.env.MESH_REGION);

  log(`\ntracing ${locations.length} harbour spurs`);
  /** Traces one entrance spur per harbour, out to the nearest corridor. */
  const traceSpurs = () => {
    for (const location of [...locations, ...CHARTED_ENDS]) {
      if (location.slug === "la_conner") continue;
      const harbour = snapHarbourToWater(grid, location, regional);
      if (harbour === null) {
        warnings.push(`${location.slug}: no navigable water within 7 km of its published position`);
        continue;
      }
      harbourCells.set(location.slug, harbour);
    const moved = haversineNm([location.lon, location.lat], cellToLonLat(grid, harbour)) * 1852;
      if (moved > 500) {
        warnings.push(
          `${location.slug}: published position is ${Math.round(moved)} m from the nearest water`
        );
      }

      const water = waterFor(grid, location);
      const path = routeToNearestTarget(water, harbour, (index) => owner.has(index));
      if (path === null) {
        warnings.push(`${location.slug}: could not reach any corridor`);
        continue;
      }

      const junctionCell = path[0] as Cell;
      const junctionIndex = junctionCell.row * grid.cols + junctionCell.col;
      const corridorId = owner.get(junctionIndex);
      const corridor = corridorId === undefined ? undefined : built.get(corridorId);
      if (corridor === undefined || corridorId === undefined) {
        warnings.push(`${location.slug}: spur landed on an unowned cell`);
        continue;
      }
      corridor.junctions.add(ownerIndex.get(junctionIndex) as number);

      // Corridor first, harbour last, finishing at the published position
      // so the graph actually terminates at the harbour.
      const line = stringPullThroughWater(water, path, MAX_DEVIATION_CELLS).map((cell) =>
        cellToLonLat(grid, cell)
      );
      const last = line.at(-1) as LonLat;
      // How far the harbour's published position is from the last cell the
      // search could prove was water. Usually metres; occasionally a
      // kilometre or more, where the entrance is finer than the raster or
      // the published position is simply inland of its own shoreline. That
      // last leg is a straight line, not traced water, and saying so in
      // the data is better than hoping nobody leans on it.
      const harbourLegMetres = Math.round(haversineNm(last, [location.lon, location.lat]) * 1852);
      if (last[0] !== location.lon || last[1] !== location.lat) line.push([location.lon, location.lat]);
      spurs.push({ location, corridorId, line, harbourLegMetres });
    }
  };
  traceSpurs();
  const harbourEdges = traceHarbourEdges(grid, locations, harbourCells, warnings, log);

  log(`  ${spurs.length} spurs traced for ${locations.length} locations`);

  // Passes and bridges belong to whichever corridor runs past them.
  const corridorList = [...built.values()];
  const passes = readJson<{ id: string; name: string; lat: number; lon: number; maxKnots?: number }[]>(
    "passes.json"
  );
  const obstructions = readJson<
    { id: string; name: string; lat: number; lon: number; clearanceFeet: number; opens: boolean }[]
  >("obstructions.json");

  const chartedSpans = new Set(CHARTED.flatMap(({ obstructionIds }) => obstructionIds));
  const elsewhere = <T extends { id: string }>(markers: readonly T[]) =>
    markers.filter(({ id }) => !CHARTED_IDS.has(id) && !chartedSpans.has(id));
  const passOwner = attachMarkers(grid, corridorList, elsewhere(passes), 2, (corridor, id) =>
    corridor.passIds.add(id)
  );
  for (const { id, untimed } of CHARTED) if (!untimed) passOwner.set(id, id);
  // A pass whose published position is a rounded-off degree can sit
  // further from the traced channel than the search allows — Swinomish
  // is named at 122°32'W and dredged at 122°30'W. Where a corridor has
  // already declared the pass by hand, take its word for it.
  for (const corridor of corridorList) {
    for (const passId of corridor.passIds) {
      if (!passOwner.has(passId)) passOwner.set(passId, corridor.spec.id);
    }
  }
  const obstructionOwner = attachMarkers(grid, corridorList, elsewhere(obstructions), 0.6, (corridor, id) =>
    corridor.obstructionIds.add(id)
  );
  for (const channel of CHARTED) {
    for (const id of channel.obstructionIds) obstructionOwner.set(id, channel.id);
  }
  log(
    `\n${passOwner.size}/${passes.length} passes and ${obstructionOwner.size}/${obstructions.length} bridges attached`
  );

  // Emit.
  const corridorLines = new Map<string, LonLat[]>();
  for (const corridor of corridorList) {
    corridorLines.set(corridor.spec.id, dressCorridor(grid, corridor.cells, corridor.junctions));
  }

  // Everything so far was drawn on the 80 m raster. Test it against the
  // shoreline itself, and trace whatever crosses it again at 10 m.
  const atSea = ([lon, lat]: LonLat) => {
    const index = grid.row(lat) * grid.cols + grid.col(lon);
    return (grid.clearance[index] ?? 0) >= 3 && grid.inland?.has(index) !== true;
  };
  const edgeId = (edge: BuiltEdge) => `edge-${edge.from}-${edge.to}`;
  const usOnly = new Set(locations.filter((location) => isUsOnly(location)).map(({ slug }) => slug));
  const refined = refineLines(
    shoreline,
    [
      ...[...corridorLines].map(([id, line]) => ({ id, line, joins: true })),
      ...spurs.map((spur) => ({
        id: `spur-${spur.location.slug}`,
        line: spur.line,
        harbourEnd: spur.location.requireWaterCell !== true,
        joins: true,
        keep: BEHIND_COASTLINE.has(spur.location.slug),
        ignoreShoals: isUsOnly(spur.location),
      })),
      ...harbourEdges
        .filter((edge) => edge.reviewed !== true)
        .map((edge) => {
          const [start, end] = edge.charted ?? [0, 0];
          return {
            id: edgeId(edge),
            line: edge.line.slice(start, edge.line.length - end),
            harbourStart: start === 0,
            harbourEnd: end === 0,
            joins: false,
            keep: BEHIND_COASTLINE.has(edge.from) || BEHIND_COASTLINE.has(edge.to),
            ignoreShoals: usOnly.has(edge.from) && usOnly.has(edge.to),
          };
        }),
    ],
    atSea,
    shoals
  );
  for (const id of corridorLines.keys()) corridorLines.set(id, refined.lines.get(id) as LonLat[]);
  for (const spur of spurs) {
    spur.line = refined.lines.get(`spur-${spur.location.slug}`) as LonLat[];
    // The last leg is a straight hop only when the position is ashore.
    spur.harbourLegMetres = Math.round(metresBetween(spur.line.at(-2) as LonLat, spur.line.at(-1) as LonLat));
  }
  for (const edge of harbourEdges) {
    const line = refined.lines.get(edgeId(edge));
    if (line === undefined) continue;
    const [start, end] = edge.charted ?? [0, 0];
    edge.line = [...edge.line.slice(0, start), ...line, ...edge.line.slice(edge.line.length - end)];
  }
  log(`\n${refined.refined} stretches re-traced at 10 m, ${refined.unresolved.length} lines not resolved`);

  const features: {
    type: "Feature";
    properties: { id: string; [key: string]: unknown };
    geometry: { type: "LineString"; coordinates: readonly LonLat[] } | { type: "Point"; coordinates: LonLat };
  }[] = [];
  for (const corridor of corridorList) {
    const line = corridorLines.get(corridor.spec.id) as LonLat[];
    features.push({
      type: "Feature",
      properties: {
        kind: "corridor",
        id: corridor.spec.id,
        name: corridor.spec.name,
        corridorClass: corridor.spec.corridorClass,
        zone: corridor.spec.zone ?? null,
        passIds: [...corridor.passIds].sort((left, right) => left.localeCompare(right)),
        obstructionIds: [...corridor.obstructionIds].sort((left, right) => left.localeCompare(right)),
        lengthNm: Math.round(lengthNm(line) * 10) / 10,
        note: corridor.spec.note ?? null,
      },
      geometry: {
        type: "LineString",
        coordinates: line.map(([lon, lat]) => [round(lon), round(lat)]),
      },
    });
  }
  for (const { id, name, zone, note, obstructionIds, line, untimed } of CHARTED) {
    features.push({
      type: "Feature",
      properties: {
        kind: "corridor",
        id,
        name,
        corridorClass: "secondary",
        zone,
        passIds: untimed ? [] : [id],
        obstructionIds,
        lengthNm: Math.round(lengthNm(line) * 10) / 10,
        note,
      },
      geometry: { type: "LineString", coordinates: line },
    });
  }
  requireSharedVertices("deception-west", deceptionWestJoin, harbourEdges);
  features.push({
    type: "Feature",
    properties: {
      kind: "corridor",
      id: "deception-west",
      name: "Open water link",
      corridorClass: "secondary",
      zone: "north-sound",
      passIds: [],
      obstructionIds: [],
      lengthNm: Math.round(lengthNm(deceptionWestJoin) * 10) / 10,
      note: "Open water west of Deception Pass, joining the lines south and north.",
    },
    geometry: { type: "LineString", coordinates: deceptionWestJoin },
  });
  for (const spur of spurs) {
    features.push({
      type: "Feature",
      properties: {
        kind: "spur",
        id: `spur-${spur.location.slug}`,
        slug: spur.location.slug,
        name: `${spur.location.name} entrance`,
        corridorId: spur.corridorId,
        lengthNm: Math.round(lengthNm(spur.line) * 100) / 100,
        harbourLegMetres: spur.harbourLegMetres,
      },
      geometry: {
        type: "LineString",
        coordinates: spur.line.map(([lon, lat]) => [round(lon), round(lat)]),
      },
    });
  }
  for (const edge of harbourEdges) {
    features.push({
      type: "Feature",
      properties: {
        kind: "edge",
        reviewed: edge.reviewed,
        id: `edge-${edge.from}-${edge.to}`,
        from: edge.from,
        to: edge.to,
        publishedNm: edge.publishedNm,
        lengthNm: Math.round(lengthNm(edge.line) * 10) / 10,
      },
      geometry: {
        type: "LineString",
        coordinates: edge.line.map(([lon, lat]) => [round(lon), round(lat)]),
      },
    });
  }
  for (const location of locations) {
    features.push({
      type: "Feature",
      properties: {
        kind: "harbour",
        id: location.slug,
        slug: location.slug,
        name: location.name,
        region: location.region,
      },
      geometry: { type: "Point", coordinates: [round(location.lon), round(location.lat)] },
    });
  }
  for (const pass of passes) {
    features.push({
      type: "Feature",
      properties: {
        kind: "pass",
        id: pass.id,
        name: pass.name,
        corridorId: passOwner.get(pass.id) ?? null,
        maxKnots: pass.maxKnots ?? null,
      },
      geometry: { type: "Point", coordinates: [round(pass.lon), round(pass.lat)] },
    });
  }

  // The one check that matters: does any emitted line cross the shoreline?
  // This tests the coastline itself, not the raster the lines were traced
  // on. Published positions are often ashore, and the lakes, the Duwamish
  // and Steveston lie behind the coastline, so a hit needs looking at.
  const crossings = (line: readonly LonLat[]) =>
    line.slice(1).filter((point, index) => shoreline.crosses(line[index] as LonLat, point)).length;
  let dryFeatures = 0;
  const checkLand = (id: string, line: readonly LonLat[]) => {
    const count = crossings(line);
    if (count === 0) return;
    dryFeatures++;
    warnings.push(`${id}: ${count} segment(s) cross the shoreline`);
  };
  for (const [id, line] of corridorLines) checkLand(id, line);
  for (const spur of spurs) checkLand(`spur-${spur.location.slug}`, spur.line);
  for (const edge of harbourEdges) checkLand(edgeId(edge), edge.line);
  log(`land check: ${dryFeatures} feature(s) cross the shoreline`);

  const components = countComponents([
    ...corridorLines.values(),
    ...CHARTED.map(({ line }) => line),
    deceptionWestJoin,
    ...spurs.map((spur) => spur.line),
    ...harbourEdges.map((edge) => edge.line),
  ]);
  const stray = components.length - 1;
  log(
    `\nconnectivity: ${components.length} component(s), largest holds ${components[0]} of ` +
      `${components.reduce((total, size) => total + size, 0)} vertices`
  );
  if (stray > 0) warnings.push(`mesh is in ${components.length} pieces, not one connected network`);

  const collection = {
    type: "FeatureCollection",
    name: "salish-mesh",
    metadata: {
      description:
        "Navigable-water network for the Salish Sea and the BC Inside Passage: deep-water " +
        "corridors, tidal passes, and an entrance spur for every harbour in the planner.",
      generatedBy: "scripts/build-mesh.ts",
      shorelineSource: "OpenStreetMap coastline (ODbL), rasterised at 80 m",
      ...(shoals !== null && {
        depthSource:
          "Canadian lines avoid shallow cells in CHS NONNA-100. Contains information licensed under " +
          "the Open Government Licence – Canada " +
          "(https://open.canada.ca/en/open-government-licence-canada). Full CHS notice: /about#chs-notice",
      }),
      caution:
        "A planning aid, not a chart. Corridors follow the middle of navigable water as OSM " +
        "describes the shoreline; they carry no soundings, clear no rocks and may cross shoals. Navigate from " +
        "current charts.",
      corridorCount: features.filter(({ properties }) => properties.kind === "corridor").length,
      spurCount: spurs.length,
      edgeCount: harbourEdges.length,
      harbourCount: locations.length,
      components: components.length,
    },
    features,
  };

  return { collection, warnings };
}

main();

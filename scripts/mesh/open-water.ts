/**
 * Straight links across open water.
 *
 * The traced lines follow named channels and published harbour pairs, so a
 * trip between two of them can go a long way round a wide strait. These links
 * join points of the network that have deep, clear water between them.
 *
 * The result is a greedy spanner. Taking the shortest pair first, a link is
 * added only where the network, with the links so far, is over `MAX_STRETCH`
 * times the straight distance. Any two of the chosen points with open water
 * between them then have a way that is at most that much longer.
 */
import { readFileSync } from "node:fs";
import { laneMiles, type TrafficLanes } from "../../packages/water-routing/src/lanes.ts";
import type { MeshGraph } from "../../packages/water-routing/src/mesh.ts";
import { haversineNm } from "../../packages/water-routing/src/geo.ts";
import type { Coordinates } from "../../packages/water-routing/src/types.ts";
import { markedFraction } from "./shoals.ts";
import type { LonLat } from "./types.ts";

/** How much further than straight across the network may be before it gets a link. */
export const MAX_STRETCH = 1.04;
/** Extra points for links, this far apart, in water too wide to have traced lines. */
const LATTICE_NM = 2;
/** Open water this far in every direction counts as wide. */
const WIDE_NM = 0.4;
/** Of the network's points this close together, only the best joined can have links. */
const POINT_SPACING_NM = 0.75;
/** Longer links gain little, because shorter ones in a row are nearly as straight. */
const MAX_LINK_NM = 10;
/** As in the engine, a clipped lane corner shorter than this does not count. */
const NEGLIGIBLE_LANE_NM = 0.05;

type Runs = Readonly<Record<string, readonly (readonly [first: number, last: number])[]>>;

/** What `open-water-depths.py` writes. */
export interface DepthFile {
  readonly step: number;
  readonly minDepthMetres: number;
  readonly open: Runs;
  /** Charted cells that are not open. */
  readonly closed?: Runs;
}

export interface OpenWater {
  readonly bounds: Box;
  readonly minDepthMetres: number;
  /** Whether the line, and a cell each side of it, lies in deep and clear water. */
  isClear(a: LonLat, b: LonLat): boolean;
}

export const readDepthFile = (path: string): DepthFile => JSON.parse(readFileSync(path, "utf8")) as DepthFile;

type Box = readonly [west: number, south: number, east: number, north: number];

const extentOf = (layers: readonly Runs[]): Box => {
  const box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [y, row] of layers.flatMap((runs) => Object.entries(runs))) {
    for (const [first, last] of row) {
      box[0] = Math.min(box[0], first);
      box[1] = Math.min(box[1], Number(y));
      box[2] = Math.max(box[2], last);
      box[3] = Math.max(box[3], Number(y));
    }
  }
  return box;
};

/**
 * Water that is open on one country's charts and not closed on the other's.
 * NOAA charts some water in Canada, with rocks and structures that the
 * Canadian depth grids leave out, so its closed cells win.
 */
export const combineDepths = (us: DepthFile, canada: DepthFile): OpenWater => {
  if (us.step !== canada.step) throw new Error("Both depth files must use the same cells");
  const { step } = us;
  const [west, south, east, north] = extentOf([us.open, canada.open]);
  // A border of two cells that are never open spares the checks below their bounds.
  const [x0, y0, cols] = [west - 2, south - 2, east - west + 5];
  const open = new Uint8Array(cols * (north - south + 5));
  const paint = (runs: Runs, value: 0 | 1) => {
    for (const [y, row] of Object.entries(runs)) {
      if (Number(y) < south || Number(y) > north) continue;
      const start = (Number(y) - y0) * cols - x0;
      for (const [first, last] of row) open.fill(value, start + Math.max(first, west), start + Math.min(last, east) + 1);
    }
  };
  paint(canada.open, 1);
  paint(us.closed ?? {}, 0);
  paint(us.open, 1);

  const isBlocked = (x: number, y: number) => {
    if (x < west || x > east || y < south || y > north) return true;
    const at = (y - y0) * cols + x - x0;
    for (const row of [at - cols, at, at + cols]) {
      if (open[row - 1] !== 1 || open[row] !== 1 || open[row + 1] !== 1) return true;
    }
    return false;
  };
  return {
    bounds: [west * step, south * step, east * step, north * step],
    minDepthMetres: Math.min(us.minDepthMetres, canada.minDepthMetres),
    isClear: ([ax, ay], [bx, by]) =>
      !isBlocked(Math.round(ax / step), Math.round(ay / step)) &&
      !isBlocked(Math.round(bx / step), Math.round(by / step)) &&
      markedFraction(ax / step, ay / step, bx / step, by / step, isBlocked) === 0,
  };
};

type Edge = { readonly to: number; readonly cost: number };

const lonLat = ({ lon, lat }: Coordinates): LonLat => [lon, lat];

const round = (value: number) => Math.round(value * 1e5) / 1e5;
const isApart = (point: Coordinates, others: readonly Coordinates[], nm: number) =>
  others.every((other) => Math.abs(other.lat - point.lat) * 60 >= nm || haversineNm(point, other) >= nm);

/** Points of the network in open water, spread out, with junctions preferred. */
const networkPoints = (graph: MeshGraph, water: OpenWater): Coordinates[] => {
  const chosen: Coordinates[] = [];
  const candidates = graph.nodes
    .filter(({ at }) => water.isClear(lonLat(at), lonLat(at)))
    .map(({ at, edges }) => ({ at, joined: new Set(edges.map(({ to }) => to)).size }))
    .sort((a, b) => b.joined - a.joined);
  for (const { at } of candidates) if (isApart(at, chosen, POINT_SPACING_NM)) chosen.push(at);
  return chosen;
};

/** Extra points on a staggered grid, wherever the water is wide. */
const latticePoints = (water: OpenWater, [west, south, east, north]: Box): Coordinates[] => {
  const points: Coordinates[] = [];
  const rows = Math.floor(((north - south) * 60) / (LATTICE_NM * Math.sqrt(0.75)));
  for (let row = 0; row <= rows; row++) {
    const lat = round(south + (row * LATTICE_NM * Math.sqrt(0.75)) / 60);
    const perNm = 1 / (60 * Math.cos((lat * Math.PI) / 180));
    for (let lon = west + (row % 2) * LATTICE_NM * perNm / 2; lon <= east; lon += LATTICE_NM * perNm) {
      const at: LonLat = [round(lon), lat];
      const isWide = Array.from({ length: 16 }, (_, turn) => (turn * Math.PI) / 8).every((angle) =>
        water.isClear(at, [at[0] + Math.sin(angle) * WIDE_NM * perNm, lat + (Math.cos(angle) * WIDE_NM) / 60]));
      if (isWide) points.push({ lon: at[0], lat });
    }
  }
  return points;
};

/** Whether the network joins two points at no more than this cost. A* with a limit. */
const isWithin = (
  nodes: readonly { readonly at: Coordinates }[], edges: readonly (readonly Edge[])[],
  start: number, goal: number, limit: number
): boolean => {
  const end = (nodes[goal] as { at: Coordinates }).at;
  const best = new Map<number, number>([[start, 0]]);
  const buckets: [node: number, cost: number][][] = [[[start, 0]]];
  const width = limit / 64;
  // Within one bucket the order does not matter, because a better cost requeues the point.
  for (const bucket of iterate(buckets)) {
    for (const [node, cost] of bucket) {
      if (cost > (best.get(node) ?? Infinity)) continue;
      if (node === goal) return true;
      for (const { to, cost: step } of edges[node] ?? []) {
        const next = cost + step;
        if (next >= (best.get(to) ?? Infinity)) continue;
        const total = next + haversineNm((nodes[to] as { at: Coordinates }).at, end);
        if (total > limit) continue;
        best.set(to, next);
        const index = Math.floor(total / width);
        const bucketOf = (buckets[index] ??= []);
        bucketOf.push([to, next]);
      }
    }
  }
  return false;
};

/** Buckets in order. A bucket can grow while it is being read. */
function* iterate<T>(buckets: readonly (readonly T[] | undefined)[]) {
  for (let index = 0; index < buckets.length; index++) {
    const bucket = buckets[index];
    if (bucket) yield bucket;
  }
}

/** The links that a network needs, on top of any it already has. */
export const openWaterLinks = (
  graph: MeshGraph, water: OpenWater, lanes: TrafficLanes, maxStretch = MAX_STRETCH
): (readonly [LonLat, LonLat])[] => {
  const nodes = graph.nodes.map(({ at }) => ({ at }));
  const edges = graph.nodes.map((node) => [...node.edges] as Edge[]);
  const indexOf = new Map(nodes.map(({ at }, index) => [lonLat(at).join(), index] as const));
  const numbered = (at: Coordinates) => {
    const known = indexOf.get(lonLat(at).join());
    if (known !== undefined) return { at, index: known };
    edges.push([]);
    return { at, index: nodes.push({ at }) - 1 };
  };
  const traced = networkPoints(graph, water);
  // A link between the two ends of a charted lane crossing is square to the lanes.
  const crossings = lanes.crossings.flatMap((line) => [line[0], line.at(-1)] as LonLat[])
    .filter((point) => water.isClear(point, point))
    .map(([lon, lat]) => ({ lon, lat }));
  const extra = [...crossings, ...latticePoints(water, water.bounds)
    .filter((at) => indexOf.has(lonLat(at).join()) || isApart(at, [...traced, ...crossings], LATTICE_NM / 2))];
  const points = [...new Map([...traced, ...extra].map((at) => [lonLat(at).join(), at])).values()].map(numbered);

  const pairs = points.flatMap((a, position) => points.slice(position + 1).flatMap((b) => {
    if (Math.abs(a.at.lat - b.at.lat) * 60 > MAX_LINK_NM) return [];
    const nm = haversineNm(a.at, b.at);
    return nm <= MAX_LINK_NM ? [{ a, b, nm }] : [];
  })).sort((left, right) => left.nm - right.nm);

  const links: (readonly [LonLat, LonLat])[] = [];
  for (const { a, b, nm } of pairs) {
    const line = [lonLat(a.at), lonLat(b.at)] as const;
    if (!water.isClear(...line) || isWithin(nodes, edges, a.index, b.index, nm * maxStretch)) continue;
    // A new line should not teach a boat to cut along a shipping lane.
    if (laneMiles(line, lanes).obliqueNm > NEGLIGIBLE_LANE_NM) continue;
    edges[a.index]?.push({ to: b.index, cost: nm });
    edges[b.index]?.push({ to: a.index, cost: nm });
    links.push(line);
  }
  return links;
};

/** Joins links end to end into fewer, longer lines, which take less room to store. */
export const joinLinks = (links: readonly (readonly [LonLat, LonLat])[]): LonLat[][] => {
  const at = new Map<string, Set<number>>();
  links.forEach((link, index) => link.forEach((point) => {
    const id = point.join();
    at.set(id, (at.get(id) ?? new Set()).add(index));
  }));
  const extend = (line: LonLat[]) => {
    for (;;) {
      const end = line.at(-1) as LonLat;
      const [next] = at.get(end.join()) ?? [];
      if (next === undefined) return line;
      const [a, b] = links[next] as readonly [LonLat, LonLat];
      at.get(a.join())?.delete(next);
      at.get(b.join())?.delete(next);
      line.push(a.join() === end.join() ? b : a);
    }
  };
  // Start where an odd number of links meet, so that few lines are left over.
  const starts = [...at].sort(([, a], [, b]) => (b.size % 2) - (a.size % 2)).map(([id]) => id);
  return starts.flatMap((id) => {
    const lines: LonLat[][] = [];
    while ((at.get(id)?.size ?? 0) > 0) lines.push(extend([id.split(",").map(Number) as [number, number]]));
    return lines;
  });
};

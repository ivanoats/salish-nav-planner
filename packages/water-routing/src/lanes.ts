import { clippedDepths, reversedDepths, type DepthRun } from "./depths.ts";
import { haversineNm } from "./geo.ts";
import { once, type MeshEdge, type MeshGraph } from "./mesh.ts";
import type { Coordinates, LonLat } from "./types.ts";

type SegmentDepths = Readonly<Record<number, readonly DepthRun[]>>;

/**
 * Charted traffic separation schemes, with the lines a track needs to stay
 * out of them and to cross them at right angles.
 */
export interface TrafficLanes {
  /** Lanes and separation zones, each with its direction of flow in degrees true. */
  readonly areas: readonly { readonly flow: number; readonly ring: readonly LonLat[] }[];
  /** Lines just outside the lanes and the precautionary areas that join them. */
  readonly rails: readonly (readonly LonLat[])[];
  /** Straight lines square to the flow, from one rail to another. */
  readonly crossings: readonly (readonly LonLat[])[];
  /** By line index, then segment index in the original geometry. */
  readonly railDepths?: Readonly<Record<number, SegmentDepths>>;
  readonly crossingDepths?: Readonly<Record<number, SegmentDepths>>;
}

/** A heading this close to square counts as crossing at right angles. */
export const SQUARE_WITHIN_DEGREES = 10;
/**
 * How many extra miles one mile in a lane at any other angle costs. High
 * enough that the search only does so where the network leaves no choice.
 */
const OBLIQUE_PENALTY = 10;
/** A crossing ends on a rail, give or take the rounding of both. */
const RAIL_SNAP_NM = 0.03;

type XY = readonly [number, number];

const NM_PER_DEGREE = 60;
/** Convert longitude to nautical miles at the local latitude. */
const lonScale = (lat: number) => NM_PER_DEGREE * Math.cos((lat * Math.PI) / 180);

const round = (value: number) => Math.round(value * 1e5) / 1e5;
const keyOf = ([lon, lat]: LonLat) => `${lon},${lat}`;
const between = ([ax, ay]: LonLat, [bx, by]: LonLat, t: number): LonLat =>
  [ax + (bx - ax) * t, ay + (by - ay) * t];
const lengthNm = ([ax, ay]: LonLat, [bx, by]: LonLat) =>
  haversineNm({ lon: ax, lat: ay }, { lon: bx, lat: by });

type Box = readonly [west: number, south: number, east: number, north: number];

const boxOf = (points: readonly LonLat[]): Box => [
  Math.min(...points.map(([lon]) => lon)), Math.min(...points.map(([, lat]) => lat)),
  Math.max(...points.map(([lon]) => lon)), Math.max(...points.map(([, lat]) => lat)),
];
const apart = (a: Box, b: Box) => a[2] < b[0] || b[2] < a[0] || a[3] < b[1] || b[3] < a[1];

const isInside = ([lon, lat]: LonLat, ring: readonly LonLat[]): boolean => {
  let inside = false;
  let [previousLon, previousLat] = ring.at(-1) ?? [0, 0];
  for (const [nextLon, nextLat] of ring) {
    if ((nextLat > lat) !== (previousLat > lat) &&
      lon < ((previousLon - nextLon) * (lat - nextLat)) / (previousLat - nextLat) + nextLon) {
      inside = !inside;
    }
    [previousLon, previousLat] = [nextLon, nextLat];
  }
  return inside;
};

const boxesOf = new WeakMap<TrafficLanes, readonly Box[]>();
const areaBoxes = (lanes: TrafficLanes): readonly Box[] => {
  const boxes = boxesOf.get(lanes) ?? lanes.areas.map(({ ring }) => boxOf(ring));
  boxesOf.set(lanes, boxes);
  return boxes;
};

/** How far a heading is from square to the flow, in [0, 90]. */
const offSquare = ([ax, ay]: LonLat, [bx, by]: LonLat, flow: number): number => {
  const heading = (Math.atan2((bx - ax) * lonScale((ay + by) / 2), (by - ay) * NM_PER_DEGREE) * 180) / Math.PI;
  const along = (((heading - flow) % 180) + 180) % 180;
  return Math.abs(along - 90);
};

export interface LaneMiles {
  readonly nm: number;
  /** Miles in the lanes on a heading that is not square to the flow. */
  readonly obliqueNm: number;
}

/**
 * Where a segment meets the edges of the rings, as fractions along it in
 * order, with both its ends.
 */
const cutsAlong = (from: LonLat, to: LonLat, rings: readonly (readonly LonLat[])[]): number[] => {
  const cuts = new Set([0, 1]);
  for (const ring of rings) {
    let previous = ring.at(-1);
    for (const point of ring) {
      const hit = previous && meeting(from, to, previous, point);
      if (hit) cuts.add(hit[0]);
      previous = point;
    }
  }
  return [...cuts].sort((a, b) => a - b);
};

/** Miles of one straight segment spent in the lanes, and at the wrong angle. */
const inLanes = (from: LonLat, to: LonLat, lanes: TrafficLanes): LaneMiles => {
  const box = boxOf([from, to]);
  const boxes = areaBoxes(lanes);
  const near = lanes.areas.filter((_, index) => !apart(box, boxes[index] as Box));
  if (near.length === 0) return { nm: 0, obliqueNm: 0 };
  // Split at every polygon boundary. Membership is constant between cuts,
  // including where a concave lane is entered more than once. A new mesh
  // vertex must not move the sampling grid and hide a clipped corner.
  const cuts = cutsAlong(from, to, near.map(({ ring }) => ring));

  let nm = 0;
  let obliqueNm = 0;
  let start = from;
  for (const t of cuts) {
    const end = between(from, to, t);
    // Shared polygon vertices can produce two cuts a few ulps apart.
    const distance = lengthNm(start, end);
    if (distance < 1e-9) continue;
    const middle = between(start, end, 0.5);
    const areas = near.filter(({ ring }) => isInside(middle, ring));
    if (areas.length > 0) {
      nm += distance;
      if (areas.some(({ flow }) => offSquare(start, end, flow) > SQUARE_WITHIN_DEGREES)) {
        obliqueNm += distance;
      }
    }
    start = end;
  }
  return { nm, obliqueNm };
};

/** Miles that each segment of a track spends in the lanes. */
export const laneMilesBySegment = (line: readonly LonLat[], lanes: TrafficLanes): LaneMiles[] =>
  line.slice(1).map((to, index) => inLanes(line[index] as LonLat, to, lanes));

/** Miles that a whole track spends in the lanes. */
export const laneMiles = (line: readonly LonLat[], lanes: TrafficLanes): LaneMiles =>
  laneMilesBySegment(line, lanes).reduce((total, { nm, obliqueNm }) =>
    ({ nm: total.nm + nm, obliqueNm: total.obliqueNm + obliqueNm }), { nm: 0, obliqueNm: 0 });

/** Where two segments meet, as the fraction along each. */
const meeting = (a: LonLat, b: LonLat, c: LonLat, d: LonLat): XY | null => {
  const [rx, ry] = [b[0] - a[0], b[1] - a[1]];
  const [sx, sy] = [d[0] - c[0], d[1] - c[1]];
  const cross = rx * sy - ry * sx;
  if (cross === 0) return null;
  const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / cross;
  const u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / cross;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [t, u] : null;
};

/** A segment that gathers the points where others join it. */
interface Link {
  readonly depths?: readonly DepthRun[];
  readonly from: LonLat;
  readonly to: LonLat;
  readonly box: Box;
  readonly joins: { readonly t: number; readonly at: LonLat }[];
}

const linksOf = (line: readonly LonLat[], bands?: SegmentDepths): Link[] => line.slice(1).map((to, index) => {
  const from = line[index] as LonLat;
  return { from, to, box: boxOf([from, to]), joins: [], depths: bands?.[index] };
});

const CELL_DEGREES = 0.05;

/** Finds the links near a box without measuring every one. */
const indexLinks = (links: readonly Link[]) => {
  const cells = new Map<string, Link[]>();
  const cellsOf = ([west, south, east, north]: Box) => {
    const names: string[] = [];
    for (let x = Math.floor(west / CELL_DEGREES); x <= Math.floor(east / CELL_DEGREES); x++) {
      for (let y = Math.floor(south / CELL_DEGREES); y <= Math.floor(north / CELL_DEGREES); y++) {
        names.push(`${x},${y}`);
      }
    }
    return names;
  };
  for (const link of links) {
    for (const name of cellsOf(link.box)) cells.set(name, [...(cells.get(name) ?? []), link]);
  }
  return (box: Box): Iterable<Link> => new Set(cellsOf(box).flatMap((name) => cells.get(name) ?? []));
};

/** Closest point of a link to a position, if within snapping distance. */
const snap = (point: LonLat, link: Link): { t: number; nm: number } => {
  const scale = lonScale(point[1]);
  const [dx, dy] = [(link.to[0] - link.from[0]) * scale, (link.to[1] - link.from[1]) * NM_PER_DEGREE];
  const [px, py] = [(point[0] - link.from[0]) * scale, (point[1] - link.from[1]) * NM_PER_DEGREE];
  const square = dx * dx + dy * dy;
  const t = square === 0 ? 0 : Math.min(1, Math.max(0, (px * dx + py * dy) / square));
  return { t, nm: Math.hypot(px - t * dx, py - t * dy) };
};

/** The nearest rail to a crossing's end, and where along it. */
const railAt = (end: LonLat, rails: readonly Link[]): { link: Link; t: number } | null => {
  let best: { link: Link; t: number } | null = null;
  let bestNm = RAIL_SNAP_NM;
  for (const link of rails) {
    const { t, nm } = snap(end, link);
    if (nm <= bestNm) [best, bestNm] = [{ link, t }, nm];
  }
  return best;
};

const alongLink = ({ from, to, joins }: Link) => {
  const points = [{ t: 0, at: from }, ...joins.toSorted((a, b) => a.t - b.t), { t: 1, at: to }];
  return points.filter(({ at }, i) => i === 0 || keyOf(at) !== keyOf(points[i - 1]!.at));
};

/**
 * A copy of the network that crosses shipping lanes at right angles.
 *
 * The network was traced along the middle of open water, which is where the
 * lanes run. The copy adds the lines beside the lanes and the square
 * crossings, joins both to the traced lines, and makes any other mile in a
 * lane expensive. Searching it then keeps a track out of the lanes until it
 * has to cross, and crosses on one heading.
 */
export const withLaneCrossings = (graph: MeshGraph, lanes: TrafficLanes): MeshGraph => {
  const nodes = graph.nodes.map(({ at }) => ({ at, edges: [] as MeshEdge[] }));
  const byKey = new Map(graph.byKey);
  const nodeAt = (point: LonLat): number => {
    const found = byKey.get(keyOf(point));
    if (found !== undefined) return found;
    byKey.set(keyOf(point), nodes.length);
    nodes.push({ at: { lon: point[0], lat: point[1] }, edges: [] });
    return nodes.length - 1;
  };
  const connect = (link: Link, costOf: (from: LonLat, to: LonLat) => number) => {
    const points = alongLink(link);
    points.slice(1).forEach((point, index) => {
      const start = points[index]!;
      const from = nodeAt(start.at), to = nodeAt(point.at);
      if (from === to) return;
      const cost = costOf(start.at, point.at);
      const depths = link.depths && clippedDepths(link.depths, start.t, point.t);
      nodes[from]!.edges.push({ to, cost, ...(depths?.length && { depths }) });
      nodes[to]!.edges.push({ to: from, cost, ...(depths?.length && { depths: reversedDepths(depths) }) });
    });
  };

  const rails = lanes.rails.flatMap((line, i) => linksOf(line, lanes.railDepths?.[i]));
  const crossings = lanes.crossings.flatMap((line, i) => {
    const [first, last] = [line[0], line.at(-1)];
    const [start, end] = [first && railAt(first, rails), last && railAt(last, rails)];
    // Join neither end unless both reach a rail.
    if (!first || !last || !start || !end) return [];
    start.link.joins.push({ t: start.t, at: first });
    end.link.joins.push({ t: end.t, at: last });
    return linksOf(line, lanes.crossingDepths?.[i]);
  });

  const railsNear = indexLinks(rails);
  const lonLat = ({ lon, lat }: Coordinates): LonLat => [lon, lat];
  graph.nodes.forEach(({ at, edges }, index) => {
    for (const { to, cost, depths } of edges) {
      const end = graph.nodes[to];
      if (to < index || end === undefined) continue;
      const [link] = linksOf([lonLat(at), lonLat(end.at)]) as [Link];
      for (const rail of railsNear(link.box)) {
        if (apart(link.box, rail.box)) continue;
        const met = meeting(link.from, link.to, rail.from, rail.to);
        if (met === null) continue;
        const [lon, lat] = between(link.from, link.to, met[0]);
        const point: LonLat = [round(lon), round(lat)];
        link.joins.push({ t: met[0], at: point });
        rail.joins.push({ t: met[1], at: point });
      }
      // Keep the depth penalty that the traced segment already carries.
      const rate = cost / lengthNm(link.from, link.to);
      connect({ ...link, depths }, (from, next) =>
        lengthNm(from, next) * rate + inLanes(from, next, lanes).obliqueNm * OBLIQUE_PENALTY);
    }
  });
  for (const rail of rails) connect(rail, lengthNm);
  for (const crossing of crossings) connect(crossing, lengthNm);

  const { us } = graph;
  let usCopy: MeshGraph | undefined;
  return {
    nodes,
    byKey,
    original: graph,
    reviewed: graph.reviewed,
    ...(us && { us: () => (usCopy ??= withLaneCrossings(us(), lanes)) }),
  };
};

/** The lanes and a network that crosses them squarely, always used together. */
export interface LaneNetwork {
  readonly lanes: TrafficLanes;
  readonly mesh: MeshGraph;
  /** The same without the network's shortcuts, if it has any. */
  readonly withoutShortcuts?: () => LaneNetwork;
  /** Traced edges before lane intersections split them. */
  readonly tracedMesh?: () => MeshGraph;
}

export const buildLaneNetwork = (mesh: MeshGraph, lanes: TrafficLanes): LaneNetwork => {
  const { withoutShortcuts } = mesh;
  return {
    lanes, mesh: withLaneCrossings(mesh, lanes),
    ...(withoutShortcuts && { tracedMesh: withoutShortcuts, withoutShortcuts: once(() => buildLaneNetwork(withoutShortcuts(), lanes)) }),
  };
};

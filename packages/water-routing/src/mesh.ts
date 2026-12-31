import { haversineNm, projectOntoPolyline } from "./geo.ts";
import type { Coordinates, Endpoint, LonLat } from "./types.ts";
import { fitsDepth, reversedDepths, isTooShallow, shallowShare, type DepthRun } from "./depths.ts";

/**
 * A network of traced, navigable water, and the shortest ways through it.
 *
 * Two lines join only where they share a coordinate exactly.
 */

/** The parts of a GeoJSON network this reads. Points are ignored. */
export interface MeshFeatureCollection {
  /** IDs of the lines a trip between US harbours may use. */
  readonly usLines?: readonly string[];
  readonly features: readonly {
    readonly geometry:
      | { readonly type: "LineString"; readonly coordinates: readonly LonLat[] }
      | { readonly type: "Point"; readonly coordinates: LonLat };
    readonly properties: Readonly<Record<string, unknown>> & {
      /**
       * Extra cost by segment index, as a fraction of the segment's length.
       * Shallow water carries one, so that a search prefers deeper water.
       */
      readonly segmentPenalties?: Readonly<Record<number, number>>;
      /** Charted depths by segment index. A segment without one is deep or unknown. */
      readonly segmentDepths?: Readonly<Record<number, readonly DepthRun[]>>;
      /**
       * True for a line that only saves distance. `findTrack` uses these where
       * they save enough to be worth leaving the other lines.
       */
      readonly shortcut?: boolean;
    };
  }[];
}

export interface MeshEdge {
  readonly to: number;
  /** Distance weighted by the fraction of this segment over shallow cells. */
  readonly cost: number;
  readonly depths?: readonly DepthRun[];
  /** Too shallow for the boat this graph was made for, except close to an end of the trip. */
  readonly shut?: boolean;
}

interface Node {
  readonly at: Coordinates;
  readonly edges: MeshEdge[];
}

export interface MeshGraph {
  /** Unsplit steps retained in a partial lane repair or a reviewed line. */
  readonly original?: MeshGraph;
  readonly depthFeet?: number;
  readonly nodes: readonly Node[];
  /** The network for a trip between US harbours. */
  readonly us?: () => MeshGraph;
  /** The network without its shortcuts, if it has any. */
  readonly withoutShortcuts?: () => MeshGraph;
  /** Direct chart-reviewed lines, indexed by the exact planning endpoints. */
  readonly reviewed: ReadonlyMap<string, readonly LonLat[]>;
  /** Node index by the original "lon,lat" coordinate pair. */
  readonly byKey: ReadonlyMap<string, number>;
}

const key = (point: LonLat) => `${point[0]},${point[1]}`;
const pairKey = (from: LonLat, to: LonLat) => `${key(from)}|${key(to)}`;

/**
 * Indexes the mesh once, so a trip's legs can be walked without rebuilding
 * it. Vertices shared between features are the same node by construction:
 * the mesh build splits a corridor wherever anything joins it, so a spur's
 * first coordinate *is* a coordinate of the corridor it hangs off.
 */
export const buildMeshGraph = (mesh: MeshFeatureCollection): MeshGraph => {
  const { usLines, features } = mesh;
  // Construct each further index only when a trip needs it.
  const traced = features.filter(({ properties }) => properties.shortcut !== true);
  return {
    ...indexMesh(mesh),
    ...(traced.length < features.length && {
      withoutShortcuts: once(() => buildMeshGraph({ ...mesh, features: traced })),
    }),
    // Substituting geometry after the search would leave the wrong junctions
    // in the path, so US trips search a network of their own.
    ...(usLines && {
      us: once(() => {
        const ids = new Set<unknown>(usLines);
        return indexMesh({ features: features.filter(({ properties }) => ids.has(properties.id)) });
      }),
    }),
  };
};

/** Makes a value the first time it is asked for, and keeps it. */
export const once = <T>(make: () => T): (() => T) => {
  let made: { readonly value: T } | undefined;
  return () => {
    made ??= { value: make() };
    return made.value;
  };
};

function indexMesh(mesh: MeshFeatureCollection): MeshGraph {
  const nodes: Node[] = [];
  const reviewed = new Map<string, readonly LonLat[]>();
  const byKey = new Map<string, number>();

  const nodeAt = (point: LonLat): number => {
    const found = byKey.get(key(point));
    if (found !== undefined) return found;
    const index = nodes.length;
    nodes.push({ at: { lon: point[0], lat: point[1] }, edges: [] });
    byKey.set(key(point), index);
    return index;
  };

  for (const feature of mesh.features) {
    if (feature.geometry.type !== "LineString") continue;
    const { segmentPenalties, segmentDepths } = feature.properties;
    const line = feature.geometry.coordinates;
    const first = line[0];
    const last = line.at(-1);
    if (feature.properties.reviewed === true && first && last && line.length > 1) {
      reviewed.set(pairKey(first, last), line);
      reviewed.set(pairKey(last, first), [...line].reverse());
    }
    for (let at = 0; at + 1 < line.length; at++) {
      const from = nodeAt(line[at] as LonLat);
      const to = nodeAt(line[at + 1] as LonLat);
      if (from === to) continue;
      const nm = haversineNm(
        (nodes[from] as Node).at,
        (nodes[to] as Node).at
      );
      const cost = nm * (1 + (segmentPenalties?.[at] ?? 0));
      const depths = segmentDepths?.[at];
      (nodes[from] as Node).edges.push({ to, cost, ...(depths && { depths }) });
      (nodes[to] as Node).edges.push({ to: from, cost, ...(depths && { depths: reversedDepths(depths) }) });
    }
  }

  return { nodes, byKey, reviewed };
}

/** How much more a mile of water too shallow for the boat costs than a deep one. */
const SHALLOW_PENALTY = 5;

const byDepth = new WeakMap<MeshGraph, Map<number, MeshGraph>>();

/**
 * The network for a boat that needs this much water: shallow lines cost more,
 * and lines too shallow even where they are deepest are shut.
 */
export const graphForDepth = (graph: MeshGraph, depthFeet: number | undefined): MeshGraph => {
  if (depthFeet === undefined) return graph;
  const known = byDepth.get(graph) ?? new Map<number, MeshGraph>();
  byDepth.set(graph, known);
  const found = known.get(depthFeet);
  if (found) return found;

  const nodes = graph.nodes.map((node) => ({
    at: node.at,
    edges: node.edges.map((edge) => {
      const share = shallowShare(edge.depths, depthFeet);
      if (share === 0) return edge;
      const nm = haversineNm(node.at, (graph.nodes[edge.to] as Node).at);
      return {
        ...edge,
        cost: Math.max(edge.cost, nm * (1 + SHALLOW_PENALTY * share)),
        shut: isTooShallow(edge.depths, depthFeet),
      };
    }),
  }));
  const { us, withoutShortcuts } = graph;
  const adapted: MeshGraph = {
    ...graph, nodes, depthFeet,
    ...(us && { us: () => graphForDepth(us(), depthFeet) }),
    ...(withoutShortcuts && { withoutShortcuts: () => graphForDepth(withoutShortcuts(), depthFeet) }),
  };
  known.set(depthFeet, adapted);
  return adapted;
};

/** Tells whether a boat may take an edge between two nodes on a trip between these ends. */
const openEdges = (graph: MeshGraph, start: number, goal: number) => {
  const ends = [start, goal].map((index) => (graph.nodes[index] as Node).at);
  return (from: number, edge: MeshEdge): boolean => !edge.shut ||
    fitsDepth(graph.nodes[from]!.at, graph.nodes[edge.to]!.at, edge.depths!, graph.depthFeet!, ends);
};

/** One step of a line along the network, with what the chart says of its depth. */
export interface DepthStep {
  readonly from: LonLat;
  readonly to: LonLat;
  readonly depths: readonly DepthRun[];
}

/** The charted depths along a line, for the steps that have any. */
export const depthsAlong = (
  graph: MeshGraph, line: readonly LonLat[], [first, last] = [line[0], line.at(-1)]
): DepthStep[] => {
  const ends = [first, last].flatMap((at) => at ? [{ lon: at[0], lat: at[1] }] : []);
  return line.slice(1).flatMap((to, index) => {
    const from = line[index] as LonLat;
    const [start, end] = [graph.byKey.get(key(from)), graph.byKey.get(key(to))];
    if (start === undefined || end === undefined) return [];
    // Where two lines share a step, the search took the cheaper open one.
    // Near either end of the trip, a shut line is open too.
    const node = graph.nodes[start] as Node;
    const closed = (edge: MeshEdge) => Number(edge.shut === true &&
      !fitsDepth(node.at, (graph.nodes[end] as Node).at, edge.depths!, graph.depthFeet!, ends));
    const [edge] = node.edges.filter((candidate) => candidate.to === end)
      .sort((a, b) => closed(a) - closed(b) || a.cost - b.cost);
    if (!edge && graph.original) return depthsAlong(graph.original, [from, to], [first, last]);
    return edge?.depths ? [{ from, to, depths: edge.depths }] : [];
  });
};

/**
 * How far a position may be from the network and still be considered on
 * it. Snapping a point further off would draw a confident line from
 * somewhere it never was.
 */
const MAX_SNAP_NM = 2;

/**
 * Nearest mesh node to a position, or null when the nearest is too far
 * to honestly call the same place.
 */
const nearestNode = (graph: MeshGraph, at: Endpoint): number | null => {
  const exact = graph.byKey.get(key([at.lon, at.lat]));
  if (exact !== undefined) return exact;
  if (at.exact) return null;

  let best: number | null = null;
  let bestNm = MAX_SNAP_NM;
  for (let index = 0; index < graph.nodes.length; index++) {
    const nm = haversineNm((graph.nodes[index] as Node).at, at);
    if (nm < bestNm) {
      bestNm = nm;
      best = index;
    }
  }
  return best;
};

/** Binary heap over (distance, node), so a long leg does not sort per pop. */
class Frontier {
  private readonly heap: [number, number][] = [];

  push(entry: [number, number]) {
    this.heap.push(entry);
    let at = this.heap.length - 1;
    while (at > 0) {
      const parent = (at - 1) >> 1;
      if ((this.heap[parent] as [number, number])[0] <= (this.heap[at] as [number, number])[0]) break;
      [this.heap[parent], this.heap[at]] = [this.heap[at] as [number, number], this.heap[parent] as [number, number]];
      at = parent;
    }
  }

  pop(): [number, number] | undefined {
    const top = this.heap[0];
    const last = this.heap.pop();
    if (this.heap.length > 0 && last !== undefined) {
      this.heap[0] = last;
      let at = 0;
      for (;;) {
        const left = 2 * at + 1;
        const right = left + 1;
        let smallest = at;
        if (left < this.heap.length && (this.heap[left] as [number, number])[0] < (this.heap[smallest] as [number, number])[0]) smallest = left;
        if (right < this.heap.length && (this.heap[right] as [number, number])[0] < (this.heap[smallest] as [number, number])[0]) smallest = right;
        if (smallest === at) break;
        [this.heap[smallest], this.heap[at]] = [this.heap[at] as [number, number], this.heap[smallest] as [number, number]];
        at = smallest;
      }
    }
    return top;
  }

  get size() {
    return this.heap.length;
  }
}

/** Follows the came-from trail back from the goal, and turns it around. */
const walkBack = (cameFrom: Int32Array, start: number, goal: number): number[] => {
  const path: number[] = [];
  for (let at = goal; at !== -1; at = cameFrom[at] as number) {
    path.push(at);
    if (at === start) break;
  }
  return path.reverse();
};

/** Dijkstra over numbered states, whatever a state stands for. */
const search = (
  size: number,
  neighbours: (state: number) => readonly { to: number; cost: number }[],
  start: number,
  goal: number
): number[] | null => {
  const distance = new Float64Array(size).fill(Number.POSITIVE_INFINITY);
  const cameFrom = new Int32Array(size).fill(-1);
  const settled = new Uint8Array(size);
  distance[start] = 0;

  const frontier = new Frontier();
  frontier.push([0, start]);
  while (frontier.size > 0) {
    const next = frontier.pop();
    if (next === undefined) break;
    const [cost, at] = next;
    if (settled[at] === 1) continue;
    settled[at] = 1;
    if (at === goal) break;
    for (const edge of neighbours(at)) {
      const candidate = cost + edge.cost;
      if (candidate < (distance[edge.to] as number)) {
        distance[edge.to] = candidate;
        cameFrom[edge.to] = at;
        frontier.push([candidate, edge.to]);
      }
    }
  }

  return settled[goal] === 1 ? walkBack(cameFrom, start, goal) : null;
};

/** The shortest path between two nodes, as node indices. */
const shortestNodePath = (graph: MeshGraph, start: number, goal: number): number[] | null => {
  const isOpen = openEdges(graph, start, goal);
  return search(graph.nodes.length, (at) =>
    (graph.nodes[at] as Node).edges.filter((edge) => isOpen(at, edge)), start, goal);
};

export const graphFor = (mesh: MeshGraph, from: Endpoint, to: Endpoint): MeshGraph =>
  from.region === "US" && to.region === "US" ? mesh.us?.() ?? mesh : mesh;

/** Resolve both endpoints once, before comparing networks with different vertices. */
export const snappedEnds = (mesh: MeshGraph, from: Endpoint, to: Endpoint) => {
  const graph = graphFor(mesh, from, to);
  const snap = (point: Endpoint) => {
    const index = nearestNode(graph, point);
    return index === null ? null : { ...point, ...graph.nodes[index]!.at, exact: true };
  };
  const start = snap(from), finish = snap(to);
  return start && finish ? { from: start, to: finish } : null;
};

/** Lane intersections can split a traced edge, so test the original network. */
export const followsEdges = (mesh: MeshGraph, from: Endpoint, to: Endpoint, line: readonly LonLat[]) => {
  const graph = graphFor(mesh, from, to);
  return line.slice(1).every((point, i) => {
    const start = graph.byKey.get(key(line[i]!));
    const end = graph.byKey.get(key(point));
    return start !== undefined && graph.nodes[start]!.edges.some((edge) => edge.to === end);
  });
};

export const reviewedPathCoordinates = (mesh: MeshGraph, from: Endpoint, to: Endpoint) =>
  graphFor(mesh, from, to).reviewed.get(pairKey([from.lon, from.lat], [to.lon, to.lat]));

const coordinatesOf = (graph: MeshGraph, path: readonly number[]): LonLat[] =>
  path.map((index) => {
    const { at } = graph.nodes[index] as Node;
    return [at.lon, at.lat] as LonLat;
  });

/**
 * The shortest way through the water from one position to another, or
 * null when the mesh cannot serve the pair.
 */
export const meshPathCoordinates = (
  mesh: MeshGraph,
  from: Endpoint,
  to: Endpoint
): LonLat[] | null => {
  const graph = graphFor(mesh, from, to);
  const start = nearestNode(graph, from);
  const goal = nearestNode(graph, to);
  if (start === null || goal === null || start === goal) return null;

  const path = shortestNodePath(graph, start, goal);
  return path && coordinatesOf(graph, path);
};

/** A position and how near a segment must come to count as reaching it. */
export interface MeshMark extends Coordinates {
  readonly withinNm: number;
}

export interface PathConstraints {
  /** Segments near these are closed. */
  readonly avoid: readonly MeshMark[];
  /** The path must come near every one of these, in whichever order is shortest. */
  readonly visit: readonly MeshMark[];
  /** Steps along the network the path may not take in this direction. */
  readonly closedSteps?: readonly (readonly [LonLat, LonLat])[];
}

/** Each extra mark doubles the search, so refuse a leg that names too many. */
const MAX_VISITS = 8;

const segmentKey = (from: number, to: number) => (from < to ? `${from}-${to}` : `${to}-${from}`);
const segmentsNear = new WeakMap<MeshGraph, Map<string, ReadonlySet<string>>>();

/** A cheap test that rules out nearly every segment before measuring it. */
const isWellClear = (mark: MeshMark, a: Coordinates, b: Coordinates): boolean => {
  const latitude = mark.withinNm / 60;
  const longitude = latitude / Math.cos((mark.lat * Math.PI) / 180) * 1.1;
  return Math.min(a.lat, b.lat) > mark.lat + latitude ||
    Math.max(a.lat, b.lat) < mark.lat - latitude ||
    Math.min(a.lon, b.lon) > mark.lon + longitude ||
    Math.max(a.lon, b.lon) < mark.lon - longitude;
};

/** The same marks recur on hundreds of legs, so remember their segments. */
const findSegmentsNear = (graph: MeshGraph, mark: MeshMark): ReadonlySet<string> => {
  const known = segmentsNear.get(graph) ?? new Map<string, ReadonlySet<string>>();
  segmentsNear.set(graph, known);
  const id = `${mark.lon},${mark.lat},${mark.withinNm}`;
  const found = known.get(id);
  if (found) return found;

  const near = new Set<string>();
  graph.nodes.forEach(({ at, edges }, from) => {
    for (const { to } of edges) {
      const end = (graph.nodes[to] as Node).at;
      if (to < from || isWellClear(mark, at, end)) continue;
      const line = [at, end];
      if ((projectOntoPolyline(mark, line)?.offsetNm ?? Infinity) <= mark.withinNm) {
        near.add(segmentKey(from, to));
      }
    }
  });
  known.set(id, near);
  return near;
};

/**
 * The shortest path that stays clear of some marks and comes near others.
 *
 * A search state is a node plus the set of marks already reached, stored as
 * bits, so it finds the best order itself.
 */
export const constrainedPathCoordinates = (
  mesh: MeshGraph,
  from: Endpoint,
  to: Endpoint,
  { avoid, visit, closedSteps = [] }: PathConstraints
): LonLat[] | null => {
  if (visit.length > MAX_VISITS) return null;
  const graph = graphFor(mesh, from, to);
  const start = nearestNode(graph, from);
  const goal = nearestNode(graph, to);
  if (start === null || goal === null || start === goal) return null;

  const closed = avoid.map((mark) => findSegmentsNear(graph, mark));
  const oneWay = new Set(closedSteps.map(([a, b]) => `${graph.byKey.get(key(a))}>${graph.byKey.get(key(b))}`));
  const wanted = visit.map((mark) => findSegmentsNear(graph, mark));
  if (wanted.some((segments) => segments.size === 0)) return null;
  const reached = (segment: string) =>
    wanted.reduce((bits, segments, at) => (segments.has(segment) ? bits | (1 << at) : bits), 0);

  const isOpen = openEdges(graph, start, goal);
  const layers = 1 << visit.length;
  const neighbours = (state: number): { to: number; cost: number }[] => {
    const node = Math.floor(state / layers);
    const bits = state % layers;
    return (graph.nodes[node] as Node).edges.flatMap((edge) => {
      const segment = segmentKey(node, edge.to);
      return !isOpen(node, edge) || oneWay.has(`${node}>${edge.to}`) || closed.some((segments) => segments.has(segment))
        ? []
        : [{ to: edge.to * layers + (bits | reached(segment)), cost: edge.cost }];
    });
  };
  const path = search(graph.nodes.length * layers, neighbours, start * layers, goal * layers + layers - 1);
  return path && coordinatesOf(graph, path.map((state) => Math.floor(state / layers)));
};

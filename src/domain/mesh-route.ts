import { haversineNm, projectOntoPolyline } from "./geo";
import type { Coordinates, Location } from "./location";
import type { LonLat } from "./route-line";

/**
 * Route geometry taken from `public/data/salish-mesh.json`.
 *
 * The planner's own tables say how far apart two harbours are and which
 * passages lie between them; they say nothing about the shape of the
 * water, so a leg drawn from its endpoints runs over whatever land is
 * in the way. The mesh is a network of traced, navigable water, and
 * walking it turns a leg into a line a boat could follow.
 *
 * Route *choice* is not this module's business — `route-graph.ts` still
 * decides which harbours a trip visits, from the published distances.
 * This only draws the water between two already-chosen points.
 */

/** The subset of the mesh file this needs. */
export interface MeshFeatureCollection {
  /** US graph in search order. IDs reuse lines, coordinates replace changed links. */
  readonly shorelineLines?: readonly (string | readonly LonLat[])[];
  readonly features: readonly {
    readonly geometry:
      | { readonly type: "LineString"; readonly coordinates: readonly LonLat[] }
      | { readonly type: "Point"; readonly coordinates: LonLat };
    readonly properties: Readonly<Record<string, unknown>> & {
      readonly segmentPenalties?: Readonly<Record<number, number>>;
    };
  }[];
}

interface Node {
  readonly at: Coordinates;
  /** Distance weighted by the fraction of this segment over shallow cells. */
  readonly edges: { to: number; cost: number }[];
}

export interface MeshGraph {
  readonly nodes: readonly Node[];
  readonly shoreline?: () => MeshGraph;
  /** Direct chart-reviewed lines, indexed by the exact planning endpoints. */
  readonly reviewed: ReadonlyMap<string, readonly LonLat[]>;
  /** Node index by rounded "lon,lat", the form the mesh file stores. */
  readonly byKey: ReadonlyMap<string, number>;
}

const key = (point: LonLat) => `${point[0]},${point[1]}`;
const pairKey = (from: LonLat, to: LonLat) => `${key(from)}|${key(to)}`;

export const reviewedPathCoordinates = (graph: MeshGraph, from: Coordinates, to: Coordinates) =>
  graph.reviewed.get(pairKey([from.lon, from.lat], [to.lon, to.lat]));

/**
 * Indexes the mesh once, so a trip's legs can be walked without rebuilding
 * it. Vertices shared between features are the same node by construction:
 * the mesh build splits a corridor wherever anything joins it, so a spur's
 * first coordinate *is* a coordinate of the corridor it hangs off.
 */
export const buildMeshGraph = (mesh: MeshFeatureCollection): MeshGraph => {
  const graph = indexMesh(mesh);
  const { shorelineLines } = mesh;
  if (!shorelineLines) return graph;
  // Construct the second index only when a US-only trip needs it. Substituting
  // geometry after the search would leave the wrong junctions in the path.
  let shoreline: MeshGraph | undefined;
  const shorelineGraph = () => {
    if (shoreline) return shoreline;
    const byId = new Map(mesh.features.filter(f => f.geometry.type === "LineString").map(f => [f.properties.id, f.geometry]));
    const features = shorelineLines.flatMap(line => {
      const geometry = typeof line === "string" ? byId.get(line) :
        { type: "LineString" as const, coordinates: line };
      return geometry ? [{ properties: {}, geometry }] : [];
    });
    shoreline = indexMesh({ features });
    return shoreline;
  };
  return { ...graph, shoreline: shorelineGraph };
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
    const { segmentPenalties } = feature.properties;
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
      (nodes[from] as Node).edges.push({ to, cost });
      (nodes[to] as Node).edges.push({ to: from, cost });
    }
  }

  return { nodes, byKey, reviewed };
}

/**
 * How far a position may be from the network and still be considered on
 * it. Every harbour in the dataset has a spur terminating on its exact
 * published position, so this only ever catches a point the mesh does
 * not cover — and snapping such a point to the nearest node regardless
 * would draw a confident line from somewhere it never was.
 */
const MAX_SNAP_NM = 2;

/**
 * Nearest mesh node to a position, or null when the nearest is too far
 * to honestly call the same place.
 *
 * A harbour normally hits its own node exactly — the mesh stores harbour
 * positions to five decimal places and its spurs terminate on them — so
 * the scan is the fallback for everything else.
 */
type Endpoint = Coordinates & Partial<Pick<Location, "region" | "itineraryName">>;

const nearestNode = (graph: MeshGraph, at: Endpoint): number | null => {
  const exact = graph.byKey.get(
    key([Math.round(at.lon * 1e5) / 1e5, Math.round(at.lat * 1e5) / 1e5])
  );
  if (exact !== undefined) return exact;
  // A named approach promises a particular endpoint in the itinerary and
  // GPX. Never silently move it to a neighbouring vertex of a stale mesh.
  if (at.itineraryName !== undefined) return null;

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

/**
 * The shortest way through the water from one position to another, or
 * null when the mesh cannot serve the pair — which the caller should
 * treat as "fall back to the straight line", not as an error.
 */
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
const shortestNodePath = (graph: MeshGraph, start: number, goal: number): number[] | null =>
  search(graph.nodes.length, (at) => (graph.nodes[at] as Node).edges, start, goal);

const graphFor = (mesh: MeshGraph, from: Endpoint, to: Endpoint): MeshGraph =>
  from.region === "US" && to.region === "US" ? mesh.shoreline?.() ?? mesh : mesh;

const coordinatesOf = (graph: MeshGraph, path: readonly number[]): LonLat[] =>
  path.map((index) => {
    const { at } = graph.nodes[index] as Node;
    return [at.lon, at.lat] as LonLat;
  });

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
 * bits. That finds the best order itself, which matters because the route
 * tables list the same passages in either direction.
 */
export const constrainedPathCoordinates = (
  mesh: MeshGraph,
  from: Endpoint,
  to: Endpoint,
  { avoid, visit }: PathConstraints
): LonLat[] | null => {
  if (visit.length > MAX_VISITS) return null;
  const graph = graphFor(mesh, from, to);
  const start = nearestNode(graph, from);
  const goal = nearestNode(graph, to);
  if (start === null || goal === null || start === goal) return null;

  const closed = avoid.map((mark) => findSegmentsNear(graph, mark));
  const wanted = visit.map((mark) => findSegmentsNear(graph, mark));
  if (wanted.some((segments) => segments.size === 0)) return null;
  const reached = (segment: string) =>
    wanted.reduce((bits, segments, at) => (segments.has(segment) ? bits | (1 << at) : bits), 0);

  const layers = 1 << visit.length;
  const neighbours = (state: number): { to: number; cost: number }[] => {
    const node = Math.floor(state / layers);
    const bits = state % layers;
    return (graph.nodes[node] as Node).edges.flatMap((edge) => {
      const segment = segmentKey(node, edge.to);
      return closed.some((segments) => segments.has(segment))
        ? []
        : [{ to: edge.to * layers + (bits | reached(segment)), cost: edge.cost }];
    });
  };
  const path = search(graph.nodes.length * layers, neighbours, start * layers, goal * layers + layers - 1);
  return path && coordinatesOf(graph, path.map((state) => Math.floor(state / layers)));
};

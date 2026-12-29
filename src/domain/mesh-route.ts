import { haversineNm } from "./geo";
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

/** Dijkstra between two nodes, as node indices. */
const shortestNodePath = (graph: MeshGraph, start: number, goal: number): number[] | null => {
  const distance = new Float64Array(graph.nodes.length).fill(Number.POSITIVE_INFINITY);
  const cameFrom = new Int32Array(graph.nodes.length).fill(-1);
  const settled = new Uint8Array(graph.nodes.length);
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
    for (const edge of (graph.nodes[at] as Node).edges) {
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

export const meshPathCoordinates = (
  mesh: MeshGraph,
  from: Endpoint,
  to: Endpoint
): LonLat[] | null => {
  const graph = from.region === "US" && to.region === "US" ? mesh.shoreline?.() ?? mesh : mesh;
  const start = nearestNode(graph, from);
  const goal = nearestNode(graph, to);
  if (start === null || goal === null || start === goal) return null;

  const path = shortestNodePath(graph, start, goal);
  return (
    path?.map((index) => {
      const node = graph.nodes[index] as Node;
      return [node.at.lon, node.at.lat] as LonLat;
    }) ?? null
  );
};

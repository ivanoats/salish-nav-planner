import type { Coordinates } from "./location";

/** Mean Earth radius in nautical miles. */
const EARTH_RADIUS_NM = 3440.065;

const toRadians = (degrees: number): number => (degrees * Math.PI) / 180;
const toDegrees = (radians: number): number => (radians * 180) / Math.PI;

/** Great-circle distance in nautical miles. */
export const haversineNm = (a: Coordinates, b: Coordinates): number => {
  const dLat = toRadians(b.lat - a.lat);
  const dLon = toRadians(b.lon - a.lon);
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);

  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;

  return 2 * EARTH_RADIUS_NM * Math.asin(Math.min(1, Math.sqrt(h)));
};

/** Initial great-circle bearing from `a` to `b`, degrees true in [0, 360). */
export const bearingDegrees = (a: Coordinates, b: Coordinates): number => {
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);
  const dLon = toRadians(b.lon - a.lon);

  const y = Math.sin(dLon) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);

  return (toDegrees(Math.atan2(y, x)) + 360) % 360;
};

/**
 * Smallest angle between two compass bearings, in [0, 180]. Direction
 * of the turn doesn't matter here — a course 90° left of the wind is as
 * far off it as one 90° right.
 */
export const angleBetweenDegrees = (a: number, b: number): number => {
  const delta = Math.abs(((a - b) % 360) + 360) % 360;
  return delta > 180 ? 360 - delta : delta;
};

/**
 * Local flat-earth projection about `origin`, in nautical miles. Over
 * the few tens of miles a single route leg spans, the error against a
 * great circle is far smaller than the precision of the underlying
 * distance tables, and it makes the projection-onto-a-segment maths
 * below plain 2D geometry.
 */
const project = (point: Coordinates, origin: Coordinates): readonly [number, number] => {
  const nmPerDegreeLat = 60;
  const nmPerDegreeLon = 60 * Math.cos(toRadians(origin.lat));
  return [(point.lon - origin.lon) * nmPerDegreeLon, (point.lat - origin.lat) * nmPerDegreeLat];
};

/**
 * How far along the `from`→`to` axis a point falls, in nautical miles,
 * measured from `from`. Negative when the point lies behind it.
 *
 * Exists to put a leg's via notes into travel order. The route tables
 * name a passage the same way whichever direction you transit it, so a
 * southbound leg can arrive with its notes listed backwards; drawing them
 * in that order sends the line up the sound and back down again.
 */
export const alongTrackNm = (
  point: Coordinates,
  from: Coordinates,
  to: Coordinates
): number => {
  const [axisX, axisY] = project(to, from);
  const axisLength = Math.hypot(axisX, axisY);
  // A zero-length leg has no axis to sort along, so every point ties and
  // the caller's stable sort leaves the listed order untouched.
  if (axisLength === 0) return 0;

  const [pointX, pointY] = project(point, from);
  return (pointX * axisX + pointY * axisY) / axisLength;
};

export interface PolylineProjection {
  /** Distance from the query point to the closest point on the line. */
  readonly offsetNm: number;
  /** Distance along the line, from its start, to that closest point. */
  readonly alongNm: number;
  /** Index of the segment the closest point falls on, for its heading. */
  readonly segmentIndex: number;
}

/**
 * Where a point falls relative to a polyline: how far off it, and how
 * far along it. Used to place a tidal pass on a day's route — a pass is
 * "on the way" when its offset is small, and the along-track distance is
 * what turns into an ETA.
 *
 * Returns null for a polyline with fewer than two points, which has no
 * geometry to measure against.
 */
export const projectOntoPolyline = (
  point: Coordinates,
  polyline: readonly Coordinates[]
): PolylineProjection | null => {
  if (polyline.length < 2) return null;

  const origin = polyline[0];
  if (origin === undefined) return null;

  const [px, py] = project(point, origin);

  let best: PolylineProjection | null = null;
  let travelled = 0;

  for (let i = 0; i < polyline.length - 1; i++) {
    const start = polyline[i];
    const end = polyline[i + 1];
    if (start === undefined || end === undefined) continue;

    const [ax, ay] = project(start, origin);
    const [bx, by] = project(end, origin);
    const dx = bx - ax;
    const dy = by - ay;
    const segmentNm = Math.hypot(dx, dy);

    // A zero-length segment still has a well-defined closest point (its
    // own endpoint); skipping the division keeps it from going NaN.
    const t =
      segmentNm === 0
        ? 0
        : Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / (segmentNm * segmentNm)));

    const offsetNm = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
    if (best === null || offsetNm < best.offsetNm) {
      best = { offsetNm, alongNm: travelled + t * segmentNm, segmentIndex: i };
    }

    travelled += segmentNm;
  }

  return best;
};

interface Step {
  readonly x: number;
  readonly y: number;
  /** Unit heading. */
  readonly east: number;
  readonly north: number;
  readonly nm: number;
}

/** The middles of equal short steps along a polyline. */
const stepsAlong = (polyline: readonly Coordinates[], maxStepNm: number): Step[] => {
  const origin = polyline[0];
  if (origin === undefined) return [];
  const flat = polyline.map((point) => project(point, origin));
  return flat.slice(1).flatMap(([endX, endY], index) => {
    const [x, y] = flat[index] as readonly [number, number];
    const nm = Math.hypot(endX - x, endY - y);
    const count = Math.ceil(nm / maxStepNm);
    return Array.from({ length: count }, (_, at) => {
      const t = (at + 0.5) / count;
      return {
        x: x + (endX - x) * t, y: y + (endY - y) * t,
        east: (endX - x) / nm, north: (endY - y) / nm, nm: nm / count,
      };
    });
  });
};

/** Cosine of 135 degrees. A pair of headings beyond it counts as opposite. */
const OPPOSITE = -Math.SQRT1_2;

/**
 * How much of a polyline is sailed again in the opposite direction, within
 * `withinNm` of itself and `nearNm` of a point. The two passes need not
 * share any vertex: lines traced separately through one channel lie a few
 * metres apart.
 */
export const doubledBackNm = (
  polyline: readonly Coordinates[],
  point: Coordinates,
  { withinNm, nearNm }: { readonly withinNm: number; readonly nearNm: number }
): number => {
  const [px, py] = project(point, polyline[0] ?? point);
  const steps = stepsAlong(polyline, withinNm / 2)
    .filter(({ x, y }) => Math.hypot(x - px, y - py) <= nearNm);
  const doubled = steps.filter((step) => steps.some((other) =>
    other.east * step.east + other.north * step.north < OPPOSITE &&
    Math.hypot(other.x - step.x, other.y - step.y) <= withinNm));
  // Both passes are counted, so halve the total.
  return doubled.reduce((total, { nm }) => total + nm, 0) / 2;
};

/** Within about 10 metres and 10 degrees, two passes run along one line. */
const SAME_LINE_NM = 0.005;
const RUNS_BACK = -Math.cos(Math.PI / 18);

/**
 * How much of a polyline runs back along a line it has already followed. The
 * two passes can share only part of a segment, and need not share a vertex.
 */
export const runsBackNm = (polyline: readonly Coordinates[]): number => {
  const origin = polyline[0];
  if (origin === undefined) return 0;
  const flat = polyline.map((point) => project(point, origin));
  const segments = flat.slice(1).flatMap(([bx, by], index) => {
    const [ax, ay] = flat[index] as readonly [number, number];
    const nm = Math.hypot(bx - ax, by - ay);
    return nm === 0 ? [] : [{ ax, ay, bx, by, nm, east: (bx - ax) / nm, north: (by - ay) / nm }];
  });
  let total = 0;
  segments.forEach((back, index) => {
    for (const out of segments.slice(0, index)) {
      if (back.east * out.east + back.north * out.north > RUNS_BACK) continue;
      // Along and off the outbound segment, at each end of the return.
      const along = [back.ax, back.bx].map((x, end) =>
        (x - out.ax) * out.east + ((end === 0 ? back.ay : back.by) - out.ay) * out.north);
      const off = [back.ax, back.bx].map((x, end) =>
        (x - out.ax) * out.north - ((end === 0 ? back.ay : back.by) - out.ay) * out.east);
      total += overlapOf(along as [number, number], off as [number, number], out.nm);
    }
  });
  return total;
};

/** Miles of a segment that lie beside another `length` long, given its ends along and off that one. */
const overlapOf = (
  [alongA, alongB]: readonly [number, number],
  [offA, offB]: readonly [number, number],
  length: number
): number => {
  // Fractions of the segment that satisfy both limits.
  const within = (a: number, b: number, low: number, high: number): readonly [number, number] => {
    if (a === b) return a >= low && a <= high ? [0, 1] : [1, 0];
    const [t, u] = [(low - a) / (b - a), (high - a) / (b - a)];
    return [Math.min(t, u), Math.max(t, u)];
  };
  const [first, last] = within(alongA, alongB, 0, length);
  const [near, far] = within(offA, offB, -SAME_LINE_NM, SAME_LINE_NM);
  const share = Math.min(1, last, far) - Math.max(0, first, near);
  return Math.max(0, share) * Math.hypot(alongB - alongA, offB - offA);
};

/**
 * The polyline without the spurs where it turns straight back along itself.
 * Joining a new stretch into a track leaves one where the new line branches
 * off part of the way along a segment that the track already followed.
 */
export const withoutSpurs = <T>(points: readonly T[], at: (point: T) => Coordinates): T[] => {
  const kept: T[] = [];
  const isSpur = (from: T, tip: T, to: T): boolean =>
    runsBackNm([from, tip, to].map(at)) >=
      Math.min(haversineNm(at(from), at(tip)), haversineNm(at(tip), at(to))) * 0.99;
  for (const point of points) {
    while (kept.length > 1 && isSpur(kept.at(-2) as T, kept.at(-1) as T, point)) kept.pop();
    const last = kept.at(-1);
    if (last === undefined || haversineNm(at(last), at(point)) > 0) kept.push(point);
  }
  return kept;
};

/** Total length of a polyline in nautical miles. */
export const polylineLengthNm = (polyline: readonly Coordinates[]): number => {
  let total = 0;
  for (let i = 0; i < polyline.length - 1; i++) {
    const start = polyline[i];
    const end = polyline[i + 1];
    if (start === undefined || end === undefined) continue;
    total += haversineNm(start, end);
  }
  return total;
};

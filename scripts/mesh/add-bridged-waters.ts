/**
 * Puts the lines of `bridged-waters.ts` into `public/data/salish-mesh.json` and
 * redraws the Ship Canal. It takes out every line that crosses a barrier there. `npm run mesh` runs it
 * after the build. It can also run alone, and running it twice changes nothing.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { polylineLengthNm } from "../../packages/water-routing/src/geo.ts";
import { toPoints } from "../../packages/water-routing/src/types.ts";
import { BRIDGED_WATERS, chartedDepths, crossesBarrier, duwamishWaterway, isClear, shipCanal, southLake, southParkMarina, unionBay, westWaterwayMouth } from "./bridged-waters.ts";
import { loadDepths } from "./depths.ts";
import { loadRuns, segmentPenalties } from "./shoals.ts";
import type { LonLat } from "./types.ts";

interface Feature {
  readonly type: "Feature";
  readonly geometry: { readonly type: string; readonly coordinates: unknown };
  readonly properties: { readonly id: string; readonly kind: string; [key: string]: unknown };
}

const here = (...path: string[]) => join(process.cwd(), ...path);
const MESH_PATH = here("public", "data", "salish-mesh.json");
const mesh = JSON.parse(readFileSync(MESH_PATH, "utf8")) as { features: Feature[]; usLines: string[] };
const depths = loadDepths(here("scripts", "mesh", "us-depths.json"));
const shoals = loadRuns(here("scripts", "mesh", "us-shoals.json"));

/** The longest run of a line, in miles, that crosses nothing. */
const clearPart = (line: readonly LonLat[]): LonLat[] => {
  const runs: LonLat[][] = [[]];
  for (const point of line) {
    const run = runs.at(-1)!;
    if (run.length > 0 && crossesBarrier(run.at(-1)!, point)) runs.push([point]);
    else run.push(point);
  }
  const miles = (run: readonly LonLat[]) => polylineLengthNm(toPoints(run));
  return runs.reduce((best, run) => miles(run) > miles(best) ? run : best, []);
};

const withLine = (feature: Feature, line: readonly LonLat[]): Feature => ({
  ...feature,
  properties: {
    ...feature.properties,
    ...(feature.properties.lengthNm !== undefined && { lengthNm: Math.round(polylineLengthNm(toPoints(line)) * 10) / 10 }),
    segmentPenalties: segmentPenalties([shoals], line),
    segmentDepths: chartedDepths(depths, line),
  },
  geometry: { type: "LineString", coordinates: line },
});

const inShipCanal = ([lon, lat]: LonLat): boolean =>
  lon >= shipCanal[0]![0] && lon <= shipCanal.at(-1)![0] && lat > 47.63 && lat < 47.668;

/** The line with its way through the Ship Canal drawn from the chart. Lines that only touch an end stay as they are. */
const throughShipCanal = (line: readonly LonLat[]): readonly LonLat[] => {
  const first = line.findIndex(inShipCanal);
  const last = line.findLastIndex(inShipCanal);
  if (first < 0) return line;
  const [start, end] = [line[first]!, line[last]!];
  if (start[0] > end[0]) return throughShipCanal(line.toReversed()).toReversed();
  if (start[0] > -122.39 || end[0] < -122.36) return line;
  const stop = unionBay.at(-1)!;
  return [
    ...line.slice(0, first),
    ...shipCanal.filter(([lon]) => lon <= end[0]),
    ...(String(end) === String(stop) ? [stop] : []),
    ...line.slice(last + 1),
  ];
};

const added = BRIDGED_WATERS.map(({ id, name, note, obstructionIds, line }) => withLine({
  type: "Feature",
  properties: {
    kind: "corridor", id, name, corridorClass: "secondary", zone: "central-sound",
    passIds: [], obstructionIds, lengthNm: 0, note,
  },
  geometry: { type: "LineString", coordinates: line },
}, line));
const ids = new Set(added.map(({ properties }) => properties.id));

const kept = mesh.features.flatMap((feature): Feature[] => {
  const { geometry, properties: { id, kind } } = feature;
  if (ids.has(id) || id === "spur-south_park") return [];
  if (geometry.type !== "LineString") {
    return [id === "south_park" ? { ...feature, geometry: { type: "Point", coordinates: southParkMarina } } : feature];
  }
  const line = geometry.coordinates as LonLat[];
  if (id.startsWith("edge-") && id.endsWith("-south_park")) {
    // Leave the old line where it nears the shore, and take the waterway from there.
    const south = line.findIndex(([lon, lat]) => lat < 47.6 && lon > -122.361 && lon < -122.3);
    return [withLine(feature, [...line.slice(0, south), ...duwamishWaterway])];
  }
  if (id === "lake-washington") return [withLine(feature, southLake)];
  if (id === "spur-union_bay") return [withLine(feature, unionBay)];
  const redrawn = throughShipCanal(line);
  if (isClear(redrawn)) return [String(redrawn) === String(line) ? feature : withLine(feature, redrawn)];
  // A harbour line that stops short is no use, but a corridor still joins others.
  if (kind !== "corridor" || id.startsWith("link-")) return [];
  return [withLine(feature, clearPart(redrawn))];
});

// Drop shortcuts and deeper ways that met another line at an end before, and now do not.
const isBeside = ({ properties: { kind } }: Feature) => kind === "deeper" || kind === "open-water";
const lineOf = ({ geometry }: Feature) => geometry.type === "LineString" ? geometry.coordinates as LonLat[] : [];
const meetings = (features: readonly Feature[]) => {
  const counts = new Map<string, number>();
  for (const feature of features) {
    for (const key of new Set(lineOf(feature).map(String))) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return (end: LonLat) => (counts.get(String(end)) ?? 0) > 1;
};
const metBefore = meetings(mesh.features);
let joined = kept;
for (let before = -1; before !== joined.length;) {
  before = joined.length;
  const meets = meetings([...joined, ...added]);
  joined = joined.filter((feature) => !isBeside(feature) ||
    [lineOf(feature)[0]!, lineOf(feature).at(-1)!].every((end) => meets(end) || !metBefore(end)));
}
const missing = BRIDGED_WATERS.flatMap(({ id, line }) => [line[0]!, line.at(-1)!].filter((end) =>
  ![westWaterwayMouth, southParkMarina].includes(end) &&
  ![...joined, ...added].some(({ geometry, properties }) => properties.id !== id && geometry.type === "LineString" &&
    (geometry.coordinates as LonLat[]).some((point) => String(point) === String(end)))).map((end) => `${id} at ${end}`));
if (missing.length > 0) throw new Error(`No line meets ${missing.join(", ")}`);

const features = [...joined, ...added];
const left = new Set(features.map(({ properties }) => properties.id));
writeFileSync(MESH_PATH, JSON.stringify({
  ...mesh, features, usLines: [...new Set([...mesh.usLines, ...ids])].filter((id) => left.has(id)),
}));
console.log(`${added.length} lines added, ${mesh.features.length - joined.length} taken out`);
console.log(mesh.features.filter(({ properties }) => !left.has(properties.id)).map(({ properties }) => properties.id).join("\n"));

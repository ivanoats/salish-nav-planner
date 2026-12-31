/**
 * Writes the charted depths of `us-depths.json` onto the lines of the built
 * network, and adds deeper ways past their shallow stretches. It runs last in
 * `npm run mesh`, and also alone, so new charts do not need a rebuild.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BRIDGED_WATERS, chartedDepths, isClear } from "./bridged-waters";
import { Shoreline } from "./refine";
import { loadCoastlineWays } from "./water-grid";
import { deeperWays, stepKey } from "./deepen";
import { loadDepths, segmentDepths } from "./depths";
import { loadRuns, segmentPenalties } from "./shoals";
import type { LonLat } from "./types";

interface Feature {
  readonly type: "Feature";
  readonly geometry: { readonly type: string; readonly coordinates: LonLat[] };
  readonly properties: { readonly id: string; readonly kind: string; [key: string]: unknown };
}

const here = (...path: string[]) => join(process.cwd(), ...path);
const MESH_PATH = here("public", "data", "salish-mesh.json");
/** Drawn by hand from the charts, so the marks and not the depths decide where they go. */
const CHARTED = new Set([
  "swinomish-channel", "skagit-bay", "port-townsend-canal", ...BRIDGED_WATERS.map(({ id }) => id),
]);

const mesh = JSON.parse(readFileSync(MESH_PATH, "utf8")) as { features: Feature[]; usLines: string[] };
const depths = loadDepths(here("scripts", "mesh", "us-depths.json"));
const shoals = loadRuns(here("scripts", "mesh", "us-shoals.json"));

const lines = mesh.features.filter(({ geometry, properties }) =>
  geometry.type === "LineString" && properties.kind !== "deeper");
// Harbour lines share the steps of these, so keep those too.
const fixed = new Set(lines.filter(({ properties }) => CHARTED.has(properties.id))
  .flatMap(({ geometry: { coordinates } }) => coordinates.slice(1).map((to, index) => stepKey(coordinates[index] as LonLat, to))));
const us = new Set(mesh.usLines);
const shore = new Shoreline(loadCoastlineWays(here("data", "coastline")));
/** The id of each way by its points, whichever way it runs. */
const seen = new Map<string, string>();
const added: Feature[] = [];
for (const { geometry, properties } of lines) {
  properties.segmentDepths = chartedDepths(depths, geometry.coordinates);
  if (!properties.segmentDepths || properties.reviewed || CHARTED.has(properties.id)) continue;
  for (const [index, coordinates] of deeperWays(depths, geometry.coordinates, fixed).entries()) {
    // The depth raster misses narrow breakwaters (Blakely Island Marina).
    if (!isClear(coordinates) || coordinates.slice(1).some((to, i) => shore.crosses(coordinates[i]!, to))) continue;
    const id = `deeper-${properties.id}-${index + 1}`;
    const same = [coordinates, coordinates.toReversed()].flatMap((way) => seen.get(JSON.stringify(way)) ?? [])[0];
    if (us.has(properties.id)) us.add(same ?? id);
    if (same !== undefined) continue;
    seen.set(JSON.stringify(coordinates), id);
    added.push({
      type: "Feature",
      properties: {
        id, kind: "deeper", beside: properties.id,
        segmentPenalties: segmentPenalties([shoals], coordinates),
        segmentDepths: segmentDepths(depths, coordinates),
      },
      geometry: { type: "LineString", coordinates },
    });
  }
}
const addedIds = new Set(added.map(({ properties }) => properties.id));
const kept = mesh.features.filter(({ properties }) => properties.kind !== "deeper");
const encoded = JSON.stringify({
  ...mesh,
  features: [...kept, ...added],
  usLines: [...us].filter((id) => !id.startsWith("deeper-") || addedIds.has(id)),
});
// Lane edges are added at runtime. Store their bands alongside their source
// coordinates so the lane graph can clip them at each new junction.
const lanesPath = here("public", "data", "traffic-lanes.json");
const lanes = JSON.parse(readFileSync(lanesPath, "utf8")) as { rails: LonLat[][]; crossings: LonLat[][] };
const bandsFor = (paths: LonLat[][]) => Object.fromEntries(paths.flatMap((line, index) => {
  const bands = segmentDepths(depths, line);
  return bands ? [[index, bands]] : [];
}));
writeFileSync(lanesPath, JSON.stringify({
  ...lanes, railDepths: bandsFor(lanes.rails), crossingDepths: bandsFor(lanes.crossings),
}));
writeFileSync(MESH_PATH, encoded);
console.log(
  `${lines.filter(({ properties }) => properties.segmentDepths).length} lines with charted depths, ` +
    `${added.length} deeper ways added, ${(encoded.length / 1e6).toFixed(2)} MB`
);

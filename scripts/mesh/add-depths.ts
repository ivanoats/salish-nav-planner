/**
 * Writes the charted depths of `us-depths.json` onto the lines of the built
 * network, and adds deeper ways past their shallow stretches. It runs last in
 * `npm run mesh`, and also alone, so new charts do not need a rebuild.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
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
const CHARTED = new Set(["swinomish-channel", "skagit-bay", "port-townsend-canal"]);

const mesh = JSON.parse(readFileSync(MESH_PATH, "utf8")) as { features: Feature[]; usLines: string[] };
const depths = loadDepths(here("scripts", "mesh", "us-depths.json"));
const shoals = loadRuns(here("scripts", "mesh", "us-shoals.json"));

const lines = mesh.features.filter(({ geometry, properties }) =>
  geometry.type === "LineString" && properties.kind !== "deeper");
// Harbour lines share the steps of these, so keep those too.
const fixed = new Set(lines.filter(({ properties }) => CHARTED.has(properties.id))
  .flatMap(({ geometry: { coordinates } }) => coordinates.slice(1).map((to, index) => stepKey(coordinates[index] as LonLat, to))));
const us = new Set(mesh.usLines);
const seen = new Set<string>();
const added: Feature[] = [];
for (const { geometry, properties } of lines) {
  properties.segmentDepths = segmentDepths(depths, geometry.coordinates);
  if (!properties.segmentDepths || properties.reviewed || CHARTED.has(properties.id)) continue;
  for (const [index, coordinates] of deeperWays(depths, geometry.coordinates, fixed).entries()) {
    const key = JSON.stringify(coordinates);
    if (seen.has(key)) continue;
    seen.add(key);
    const id = `deeper-${properties.id}-${index + 1}`;
    added.push({
      type: "Feature",
      properties: {
        id, kind: "deeper", beside: properties.id,
        segmentPenalties: segmentPenalties([shoals], coordinates),
        segmentDepths: segmentDepths(depths, coordinates),
      },
      geometry: { type: "LineString", coordinates },
    });
    if (us.has(properties.id)) us.add(id);
  }
}
const addedIds = new Set(added.map(({ properties }) => properties.id));
const kept = mesh.features.filter(({ properties }) => properties.kind !== "deeper");
const encoded = JSON.stringify({
  ...mesh,
  features: [...kept, ...added],
  usLines: [...us].filter((id) => !id.startsWith("deeper-") || addedIds.has(id)),
});
writeFileSync(MESH_PATH, encoded);
console.log(
  `${lines.filter(({ properties }) => properties.segmentDepths).length} lines with charted depths, ` +
    `${added.length} deeper ways added, ${(encoded.length / 1e6).toFixed(2)} MB`
);

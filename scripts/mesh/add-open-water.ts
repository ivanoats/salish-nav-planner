/**
 * Adds straight open water links to `public/data/salish-mesh.json`, replacing
 * any it already has. `npm run mesh` runs this after the build. Run it alone
 * with `npm run mesh:open-water`.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { TrafficLanes } from "../../packages/water-routing/src/lanes.ts";
import { polylineLengthNm } from "../../packages/water-routing/src/geo.ts";
import { buildMeshGraph, type MeshFeatureCollection } from "../../packages/water-routing/src/mesh.ts";
import { toPoints } from "../../packages/water-routing/src/types.ts";
import { isClear } from "./bridged-waters.ts";
import { combineDepths, joinLinks, openWaterLinks, readDepthFile } from "./open-water.ts";
import type { LonLat } from "./types.ts";

const MESH_PATH = join(process.cwd(), "public", "data", "salish-mesh.json");
const LANES_PATH = join(process.cwd(), "public", "data", "traffic-lanes.json");
const US_DEPTHS = join(process.cwd(), "scripts", "mesh", "us-open-water.json");
const CANADA_DEPTHS = join(process.cwd(), "data", "nonna-canada-bc", "open-water.json");
const KIND = "open-water";

const usDepths = readDepthFile(US_DEPTHS);
// As in the build, this leaves the Canadian grids out even if they are there.
const canadaDepths = process.env.MESH_WITHOUT_DEPTHS === "1" ? { ...usDepths, open: {}, closed: {} } : readDepthFile(CANADA_DEPTHS);
const water = combineDepths(usDepths, canadaDepths);
const lanes = JSON.parse(readFileSync(LANES_PATH, "utf8")) as TrafficLanes;
const built = JSON.parse(readFileSync(MESH_PATH, "utf8")) as MeshFeatureCollection & { usLines: readonly string[] };

const features = built.features.filter(({ properties }) => properties.kind !== KIND);
const isLink = new Set(built.features.filter(({ properties }) => properties.kind === KIND).map(({ properties }) => properties.id));
const usLines = built.usLines.filter((id) => !isLink.has(id));

const toFeatures = (links: readonly (readonly [LonLat, LonLat])[], prefix: string) => joinLinks(links.filter(isClear)).map((line, index) => ({
  type: "Feature",
  properties: {
    kind: KIND, id: `${prefix}-${index + 1}`, shortcut: true,
    lengthNm: Math.round(polylineLengthNm(toPoints(line)) * 10) / 10,
    minDepthMetres: water.minDepthMetres,
  },
  geometry: { type: "LineString" as const, coordinates: line },
}));

// Trips between US harbours use a smaller network, which needs links of its own.
const us = buildMeshGraph({ features, usLines }).us?.();
if (us === undefined) throw new Error("The mesh has no US lines");
const usLinks = toFeatures(openWaterLinks(us, water, lanes), "open-water-us");
const otherLinks = toFeatures(openWaterLinks(buildMeshGraph({ features: [...features, ...usLinks] }), water, lanes), "open-water");

writeFileSync(MESH_PATH, JSON.stringify({
  ...built,
  features: [...features, ...usLinks, ...otherLinks],
  usLines: [...usLines, ...usLinks.map(({ properties }) => properties.id)],
}));
console.log(`${usLinks.length} open water lines for US trips and ${otherLinks.length} more for the rest`);

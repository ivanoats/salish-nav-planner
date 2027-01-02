import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildMeshGraph, polylineLengthNm } from "@ivanoats/water-routing";
import { loadDataset } from "../src/adapters/inbound/next/load-dataset";
import { serializeGpx } from "../src/adapters/outbound/gpx-serializer";
import { buildGpxExport, type GpxRoute } from "../src/application/gpx-export";
import { createComposition } from "../src/composition-root";

const cases = [
  ["open", "anacortes", "bellingham", 50],
  ["swinomish", "la_conner", "oak_harbor", 50],
  ["deception", "cornet_bay", "port_townsend", 50],
  ["detour", "port_townsend", "port_ludlow", 60],
  ["canal", "port_townsend", "port_ludlow", 50],
  ["active", "point_roberts", "montague", 50],
  ["long", "sidney", "bellingham", 50],
  ["round", "anacortes", "bellingham", 50],
] as const;

const data = await loadDataset();
const planner = createComposition(data);
const places = new Map(data.locations.map((loc) => [loc.slug, loc]));
const mesh = buildMeshGraph(JSON.parse(readFileSync("public/data/salish-mesh.json", "utf8")));
const folder = mkdtempSync(join(tmpdir(), "gpx-review-"));

function generate([id, a, b, mastHeightFeet]: typeof cases[number], reverse: boolean) {
  const round = id === "round";
  const name = reverse ? id + "-return" : id;
  const days = planner.planTrip({
    startSlug: reverse ? b : a,
    firstDestinationSlug: reverse ? a : b,
    endSlug: round ? a : null,
    days: round ? 2 : 1,
    mastHeightFeet, draftFeet: 5, range: { minNm: 18, maxNm: 48 }, overrides: new Map(),
  }, mesh);
  const result = buildGpxExport(days, places, "ready");
  if (result.status !== "ready") throw new Error(name + ": " + result.reason);
  writeFileSync(join(folder, name + ".gpx"), serializeGpx(result.routes), { flag: "wx" });
  for (const [index, route] of result.routes.entries()) {
    const legs = days[index]!.route!.legs;
    const nm = polylineLengthNm(route.points.map(({ coordinates: [lon, lat] }) => ({ lon, lat })));
    console.error(name, route.points.length, nm.toFixed(3),
      legs.map((leg) => [leg.to, leg.nm, leg.via, leg.shallows?.length]));
  }
  return result.routes;
}

const batch: GpxRoute[] = [];
let long: GpxRoute | undefined;
for (const fixture of cases) {
  const [id] = fixture;
  const routes = generate(fixture, false);
  if (id !== "round") generate(fixture, true);
  if (id === "long") long = routes[0];
  // Round already includes both open water directions. The labels
  // distinguish the two Port Townsend routes in Route Manager.
  if (id === "open") continue;
  for (const route of routes) {
    batch.push({ ...route, name: `GPX53-${batch.length + 1} ${route.name}` });
  }
}

// Exercise a longer point list even when the itinerary gets shorter.
if (!long) throw new Error("Missing long route");
const points = [...long.points, ...long.points.slice(0, -1).reverse()];
batch.push({ name: `GPX53-${batch.length + 1} Point count control`, points });
writeFileSync(join(folder, "GPX53.gpx"), serializeGpx(batch), { flag: "wx" });
console.log(folder);

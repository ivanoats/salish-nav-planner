import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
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

async function main() {
  const folder = process.argv[2];
  if (!folder) throw new Error("Provide a new output directory");
  const data = await loadDataset();
  const planner = createComposition(data);
  const places = new Map(data.locations.map((loc) => [loc.slug, loc]));
  const mesh = buildMeshGraph(JSON.parse(readFileSync("public/data/salish-mesh.json", "utf8")));
  const batch: GpxRoute[] = [];
  let long: GpxRoute | undefined;
  mkdirSync(folder);
  for (const [id, a, b, mastHeightFeet] of cases) {
    const round = id === "round";
    for (const reverse of round ? [false] : [false, true]) {
      const startSlug = reverse ? b : a;
      const name = reverse ? id + "-return" : id;
      const days = planner.planTrip({
        startSlug, firstDestinationSlug: reverse ? a : b, endSlug: round ? a : null, days: round ? 2 : 1,
        mastHeightFeet, draftFeet: 5, range: { minNm: 18, maxNm: 48 }, overrides: new Map(),
      }, mesh);
      const result = buildGpxExport(days, places, "ready");
      if (result.status !== "ready") {
        console.error(name, result.reason);
        process.exitCode = 1;
        continue;
      }
      writeFileSync(join(folder, name + ".gpx"), serializeGpx(result.routes), { flag: "wx" });
      if (id === "long" && !reverse) long = result.routes[0];
      // Round already includes both open water directions. The labels
      // distinguish the two Port Townsend routes in Route Manager.
      if (!reverse && id !== "open") {
        for (const route of result.routes) {
          batch.push({ ...route, name: `GPX53-${batch.length + 1} ${route.name}` });
        }
      }
      for (const [index, route] of result.routes.entries()) {
        const legs = days[index]!.route!.legs;
        const nm = polylineLengthNm(route.points.map(({ coordinates: [lon, lat] }) => ({ lon, lat })));
        console.log(name, route.points.length, nm.toFixed(3),
          legs.map((leg) => [leg.to, leg.nm, leg.via, leg.shallows?.length]));
      }
    }
  }
  if (process.exitCode) return;
  // A long control independent of how many points the real route uses.
  if (!long) throw new Error("Missing long route");
  const points = [...long.points];
  points.push(...long.points.slice(0, -1).reverse());
  batch.push({ name: "GPX53-9 Point count control", points });
  writeFileSync(join(folder, "GPX53.gpx"), serializeGpx(batch), { flag: "wx" });
}

void main();

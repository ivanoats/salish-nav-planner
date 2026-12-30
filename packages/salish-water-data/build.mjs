/** Copies the planner's committed map data into `dist/`, ready to publish. */
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const source = new URL("../../public/data/", import.meta.url);
const dist = new URL("./dist/", import.meta.url);
const read = (name) => JSON.parse(readFileSync(new URL(name, source), "utf8"));
const write = (name, value) => writeFileSync(new URL(name, dist), JSON.stringify(value));

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist);

const network = read("salish-mesh.json");
// nwcruising.net's mileages are not ours to redistribute.
for (const { properties } of network.features) delete properties.publishedNm;
// The planner's About page is not part of the package. The README has the notice.
network.metadata.depthSource = network.metadata.depthSource.replace("/about#chs-notice", "see the package README");
write("network.json", network);
write("lanes.json", read("traffic-lanes.json"));
write("spans.json", read("obstructions.json"));
write("passes.json", read("passes.json"));
for (const name of ["index.js", "index.d.ts"]) {
  cpSync(new URL(`./src/${name}`, import.meta.url), new URL(name, dist));
}

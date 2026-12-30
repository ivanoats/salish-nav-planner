/**
 * Packs both npm packages, installs them in an empty project, and finds a
 * route there. The app imports the engine's source, so only this checks
 * what npm would publish.
 *
 * Run: npm run test:packages
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = process.cwd();
// `npm run` sets this. It runs the same npm, wherever PATH points.
const NPM = process.env.npm_execpath;
assert(NPM, "Run this with `npm run test:packages`");
const PACKAGES = ["packages/water-routing", "packages/salish-water-data"];

const consumer = `
import { lanes, network, passes, spans } from "@ivanoats/salish-water-data";
import { buildLaneNetwork, buildMeshGraph, findTrack, type TrackRequest } from "@ivanoats/water-routing";

const water = buildMeshGraph(network);
buildLaneNetwork(water, lanes);
const trip = (airDraftFeet: number) => {
  const request: TrackRequest = {
    from: { lon: -122.6833, lat: 47.9167 }, to: { lon: -122.75, lat: 48.1167 }, spans, airDraftFeet,
  };
  const result = findTrack(water, request);
  return result.status === "found" ? { nm: result.nm, spans: result.spans.map(({ id }) => id) } : result;
};
console.log(JSON.stringify({
  low: trip(48), tall: trip(63), passes: passes.length,
  mileages: network.features.filter(({ properties }) => "publishedNm" in properties).length,
}));
`;

const dir = mkdtempSync(join(tmpdir(), "water-routing-"));
try {
  const tarballs = PACKAGES.map((path) => {
    const output = execFileSync(process.execPath, [NPM, "pack", "--json", "--pack-destination", dir], {
      cwd: join(ROOT, path), encoding: "utf8", stdio: ["ignore", "pipe", "inherit"],
    });
    const [{ filename, size, files }] = JSON.parse(output.slice(output.indexOf("[\n")));
    console.log(`${filename}: ${Math.round(size / 1024)} KB, ${files.length} files`);
    for (const name of ["LICENSE", "README.md", "dist/index.js", "dist/index.d.ts"]) {
      assert(files.some(({ path: file }) => file === name), `${path} is missing ${name}`);
    }
    return join(dir, filename);
  });

  writeFileSync(join(dir, "package.json"), JSON.stringify({ type: "module", private: true }));
  writeFileSync(join(dir, "consumer.ts"), consumer);
  execFileSync(process.execPath, [NPM, "install", "--no-audit", "--no-fund", "--offline", ...tarballs], { cwd: dir, stdio: "inherit" });
  execFileSync(process.execPath, [
    join(ROOT, "node_modules", "typescript", "bin", "tsc"), "--strict", "--target", "es2023",
    "--module", "nodenext", "--lib", "es2023,dom", "consumer.ts",
  ], { cwd: dir, stdio: "inherit" });
  const result = JSON.parse(execFileSync(process.execPath, ["consumer.js"], { cwd: dir, encoding: "utf8" }));
  console.log(result);

  // Port Ludlow to Port Townsend: a low mast fits the canal bridge, and a
  // tall one goes round Marrowstone Island.
  assert.deepEqual(result.low.spans, ["port-townsend-canal"]);
  assert.deepEqual(result.tall.spans, []);
  assert(result.tall.nm > result.low.nm);
  assert.equal(result.mileages, 0);
} finally {
  rmSync(dir, { recursive: true, force: true });
}

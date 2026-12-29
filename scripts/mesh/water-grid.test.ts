// @vitest-environment node
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Hazard } from "./water-grid";

const LON = -124;
const LAT = 49.5;
/** Metres east and north of the middle of the test region. */
const at = (east: number, north: number): [number, number] => [
  LON + east / (111_320 * Math.cos((LAT * Math.PI) / 180)),
  LAT + north / 111_320,
];

/** A closed coastline with land on its left, given anticlockwise, with a point every 50 m. */
const ring = (corners: readonly [number, number][]) => {
  const flat: number[] = [];
  corners.forEach(([x0, y0], i) => {
    const [x1, y1] = corners[(i + 1) % corners.length] as [number, number];
    const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 50);
    for (let step = 0; step < steps; step++) {
      flat.push(...at(x0 + ((x1 - x0) * step) / steps, y0 + ((y1 - y0) * step) / steps));
    }
  });
  return [...flat, flat[0] as number, flat[1] as number];
};

const wetAt = async (corners: readonly [number, number][], hazards: readonly Hazard[] = []) => {
  const cacheDir = mkdtempSync(join(tmpdir(), "coastline-"));
  writeFileSync(join(cacheDir, "tile.json"), JSON.stringify([{ id: 1, flat: ring(corners) }]));
  const { buildWaterGrid } = await import("./water-grid");
  const grid = buildWaterGrid({
    cacheDir, inlandDir: cacheDir, seeds: [at(-4500, 0)], inland: [], patches: [], hazards, mustBeDry: [],
  });
  return (east: number, north: number) => {
    const [lon, lat] = at(east, north);
    return grid.water[grid.row(lat) * grid.cols + grid.col(lon)] === 1;
  };
};

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("MESH_REGION", [...at(-5000, -5000), ...at(5000, 5000)].join(","));
});
afterEach(() => vi.unstubAllEnvs());

it("keeps an island dry when a cove is narrow enough for a sea-side seed to cross", async () => {
  // The cove is 100 m wide, so 200 m to starboard of either bank is inland.
  const wet = await wetAt([
    [-1500, -1500], [1500, -1500], [1500, 1500], [50, 1500], [50, 300], [-50, 300], [-50, 1500], [-1500, 1500],
  ]);
  expect(wet(-900, 0)).toBe(false);
  expect(wet(900, 0)).toBe(false);
  expect(wet(3000, 0)).toBe(true);
});

it("opens a bay whose entrance is narrower than a cell", async () => {
  // A lagoon joined to the sea by a gap 20 m wide and 60 m long.
  const wet = await wetAt([
    [-1500, -1500], [1500, -1500], [1500, 1500], [10, 1500], [10, 1440], [600, 1440], [600, 180],
    [-600, 180], [-600, 1440], [-10, 1440], [-10, 1500], [-1500, 1500],
  ]);
  expect(wet(0, 800)).toBe(true);
  expect(wet(0, -800)).toBe(false);
});

it("closes the water round a charted danger", async () => {
  const wet = await wetAt(
    [[-1500, -1500], [1500, -1500], [1500, 1500], [-1500, 1500]],
    [{ name: "rock", at: at(3000, 0), radiusMetres: 300 }]
  );
  expect(wet(3000, 0)).toBe(false);
  expect(wet(3000, 200)).toBe(false);
  expect(wet(3000, 500)).toBe(true);
});

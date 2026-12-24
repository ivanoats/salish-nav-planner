// @vitest-environment node
import { describe, expect, it } from "vitest";
import { reviewedHarbourEdge, snapHarbourToWater } from "./harbour";
import type { WaterGrid } from "./water-grid";

const grid: WaterGrid = {
  cols: 3, rows: 3, minLon: 0, minLat: 0, dLon: 1, dLat: 1,
  water: new Uint8Array([1, 1, 1, 1, 0, 1, 1, 1, 1]),
  clearance: new Uint8Array(9).fill(1),
  col: Math.floor, row: Math.floor,
  lon: (col) => col + 0.5, lat: (row) => row + 0.5,
};
const reviewed = { slug: "reviewed", lon: 1.5, lat: 1.5, requireWaterCell: true };

describe("snapHarbourToWater", () => {
  it.each([
    { lon: -0.5, lat: 1.5 }, { lon: 3, lat: 1.5 },
    { lon: 1.5, lat: -0.5 }, { lon: 1.5, lat: 3 },
  ])("skips an excluded regional endpoint at $lon,$lat", (point) => {
    expect(snapHarbourToWater(grid, { ...reviewed, ...point }, true)).toBeNull();
  });

  it.each([false, true])("rejects a dry reviewed endpoint with regional=%s", (regional) => {
    expect(() => snapHarbourToWater(grid, reviewed, regional)).toThrow(
      "reviewed: chart-reviewed approach is outside the mesh's water cells"
    );
  });

  it("rejects an out-of-grid reviewed endpoint in a full build", () => {
    expect(() => snapHarbourToWater(grid, { ...reviewed, lon: -0.5 }, false)).toThrow();
  });

  it.each([false, true])("uses a wet reviewed endpoint with regional=%s", (regional) => {
    expect(snapHarbourToWater(grid, { ...reviewed, lon: 0.5 }, regional)).toEqual({ col: 0, row: 1 });
  });

  it("preserves nearby water snapping for ordinary harbour positions", () => {
    expect(snapHarbourToWater(grid, { ...reviewed, requireWaterCell: false }, false)).not.toBeNull();
  });
});

describe("reviewedHarbourEdge", () => {
  const origin = { slug: "anacortes", lon: -122.593, lat: 48.512 };
  const destination = { slug: "bellingham", lon: -122.5085, lat: 48.752 };

  it("keeps the same bends for either orientation and harbour name", () => {
    const line = reviewedHarbourEdge(origin, destination);
    expect(line?.length).toBeGreaterThan(2);
    expect(reviewedHarbourEdge({ ...destination, slug: "squalicum" }, origin))
      .toEqual(line?.toReversed());
  });

  it("requires review when either end moves and leaves other pairs to the raster", () => {
    expect(() => reviewedHarbourEdge({ ...origin, lat: 48.513 }, destination)).toThrow("endpoint moved");
    expect(() => reviewedHarbourEdge({ ...destination, lon: -122.51 }, origin)).toThrow("endpoint moved");
    expect(reviewedHarbourEdge(origin, { ...destination, slug: "elsewhere" })).toBeNull();
  });
});

it("requires a new Swinomish review when either planning endpoint moves", () => {
  const start = { slug: "la_conner", lon: -122.4969, lat: 48.40072 };
  const end = { slug: "oak_harbor", lon: -122.6495, lat: 48.277 };
  const line = reviewedHarbourEdge(start, end);
  expect(line).toHaveLength(34);
  expect(reviewedHarbourEdge(end, start)).toEqual(line?.toReversed());
  expect(() => reviewedHarbourEdge({ ...start, lon: -122.49646 }, end)).toThrow("endpoint moved");
  expect(() => reviewedHarbourEdge({ ...end, lat: 48.2849 }, start)).toThrow("endpoint moved");
});

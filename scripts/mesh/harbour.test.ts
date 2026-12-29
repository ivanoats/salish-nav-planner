// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { LonLat } from "./types";
import { chartedDeparture, reviewedHarbourEdge, snapHarbourToWater } from "./harbour";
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

describe("chartedDeparture", () => {
  it.each([
    { slug: "shilshole", to: "edmonds", port: [-122.41116, 47.67754],
      join: [-122.41495, 47.67717], lastBend: [-122.41419, 47.67762] },
    { slug: "oak_harbor", to: "langley", port: [-122.6495, 48.277],
      join: [-122.64305, 48.26579], lastBend: [-122.6415, 48.2685] },
    { slug: "orcas", to: "friday", port: [-122.94464, 48.59697],
      join: [-122.94518, 48.59493], lastBend: [-122.94565, 48.59615] },
  ] as const)("finds the $slug junction after refinement and preserves the rest of the trace",
    ({ slug, to, port, join, lastBend }) => {
      const bend: LonLat = [port[0] + 0.0001, port[1]];
      const beyond: LonLat = [join[0] - 0.0001, join[1]];
      const traced = chartedDeparture(slug, [port, bend, join, beyond], to);
      expect(traced[0]).toEqual(port);
      expect(traced.slice(-3)).toEqual([lastBend, join, beyond]);
      expect(chartedDeparture(slug, [port, bend, port, bend, join, beyond], to)).toEqual(traced);
      expect(() => chartedDeparture(slug, [port, bend], to)).toThrow("No charted junction");
      expect(() => chartedDeparture(slug, [bend, join], to)).toThrow("endpoint moved");
    });

  it("keeps the Oak Harbor spur joined at Penn Cove", () => {
    const port: LonLat = [-122.6495, 48.277];
    const junction: LonLat = [-122.64191, 48.23489];
    expect(chartedDeparture("oak_harbor", [port, junction]).slice(-2))
      .toEqual([[-122.64, 48.262], junction]);
    expect(() => chartedDeparture("oak_harbor", [port])).toThrow("No charted junction");
  });

  it("leaves southbound Shilshole traces alone", () => {
    const line: LonLat[] = [[-122.41116, 47.67754], [-122.41134, 47.67434]];
    for (const to of [undefined, "carillon_point", "kirkland"]) {
      expect(chartedDeparture("shilshole", line, to)).toEqual(line);
    }
  });
});

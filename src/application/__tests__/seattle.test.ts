import { readFileSync } from "node:fs";
import { renderHook } from "@testing-library/react";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { loadDataset, type Dataset } from "@/adapters/inbound/next/load-dataset";
import { createComposition } from "@/composition-root";
import { useTripPlan } from "@/components/use-trip-plan";
import { buildMeshGraph } from "@ivanoats/water-routing";
import { buildRouteGraph, findRoute, shortestDistancesFrom } from "../route-graph";
import { decodeSharedTrip, encodeSharedTrip } from "../shareable-trip-url";

vi.mock("@/components/use-conditions", async () => {
  const { EMPTY_WIND_FIELD } = await import("@/domain/wind-field");
  return {
    useWindField: () => ({ windField: EMPTY_WIND_FIELD, status: "idle" }),
    usePassCurrents: () => ({ currentsByPassId: new Map(), status: "idle" }),
  };
});

const mesh = buildMeshGraph(JSON.parse(readFileSync("public/data/salish-mesh.json", "utf8")));
let data: Dataset;
beforeAll(async () => {
  vi.stubEnv("SCRAPED_DATA_DIR", "src/application/__tests__/fixtures/seattle");
  data = await loadDataset();
});
afterAll(() => vi.unstubAllEnvs());

it.each(["seattle", "bell_street_marina"])("reopens the Shilshole round trip via %s", (slug) => {
  const query = new URLSearchParams(
    `v=2&s=shilshole.edmonds.${slug}.shilshole&d=2026-12-27&t=480&a=3&b=6&k=6&m=50&w=1&r=1`
  );
  const { state, issues } = decodeSharedTrip(query, new Set(data.locations.map(l => l.slug)));
  expect(issues).toEqual([]);
  if (!state) throw new Error("Missing trip");
  const planner = createComposition(data);
  const { result, rerender } = renderHook(
    (ready) => useTripPlan(planner, state, ready ? mesh : null), { initialProps: false }
  );
  for (const ready of [false, true]) {
    rerender(ready);
    const legs = result.current.tripDays.map(day => day.route?.legs);
    expect(legs.map(day => day?.map(leg => [leg.from, leg.to, leg.nm]))).toEqual([
      [["shilshole", "edmonds", 8]],
      [["edmonds", "bell_street_marina", 14.6]],
      [["bell_street_marina", "shilshole", 7.2]],
    ]);
    for (const leg of legs.flat()) {
      expect(leg?.obstructionIds).toEqual([]);
      expect(leg?.track?.source).toBe(ready ? "mesh" : "approximate");
    }
  }
  expect(encodeSharedTrip(state).get("s")).toBe("shilshole.edmonds.bell_street_marina.shilshole");
});

it("keeps the local distances symmetric and consistent with stop ranking", () => {
  const graph = buildRouteGraph(data.edges, data);
  for (const [other, nm] of [["shilshole", 7.2], ["edmonds", 14.6]] as const) {
    for (const [from, to] of [[other, "bell_street_marina"], ["bell_street_marina", other]] as const) {
      expect(shortestDistancesFrom(graph, from, 150).get(to)).toBe(nm);
      expect(findRoute(graph, from, to, 150)?.totalNm).toBe(nm);
    }
  }
});

it("distinguishes Elliott Bay approaches from a real Ship Canal transit", () => {
  const graph = buildRouteGraph(data.edges, data);
  for (const from of ["edmonds", "shilshole"]) {
    expect(findRoute(graph, from, "elliott_bay_marina", 50)?.legs[0]?.obstructionIds).toEqual([]);
  }
  expect(findRoute(graph, "shilshole", "kirkland", 50)?.legs[0]?.obstructionIds).toEqual(
    expect.arrayContaining(["salmon-bay-rr-bridge", "ballard-bridge", "aurora-bridge"])
  );
  expect(findRoute(graph, "kirkland", "shilshole", 150)).toBeNull();
  expect(findRoute(graph, "edmonds", "ballard_locks", 50)?.legs[0]?.obstructionIds)
    .toEqual(["salmon-bay-rr-bridge"]);
  expect(findRoute(graph, "ballard_locks", "kirkland", 50)?.legs[0]?.obstructionIds)
    .toEqual(["ballard-bridge", "fremont-bridge", "aurora-bridge", "ship-canal-bridge", "university-bridge", "montlake-bridge"]);
});

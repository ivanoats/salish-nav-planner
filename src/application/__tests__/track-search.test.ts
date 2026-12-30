// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createComposition } from "@/composition-root";
import { projectOntoPolyline } from "@ivanoats/water-routing";
import type { Location, Waypoint } from "@/domain/location";
import { buildMeshGraph, constrainedPathCoordinates, type MeshFeatureCollection } from "@ivanoats/water-routing";
import type { Obstruction } from "@/domain/obstruction";
import type { TidalPass } from "@/domain/pass";
import type { RouteEdge } from "@/domain/route";
import type { LonLat } from "@/domain/route-line";

// On the equator one minute is one nautical mile in both directions, so
// these fixtures give positions in miles east and north of "a".
const at = (east: number, north: number): LonLat => [east / 60, north / 60];
const place = ([lon, lat]: LonLat) => ({ lon, lat });
const harbour = (slug: string, position: LonLat): Location =>
  ({ slug, name: slug, region: "US", ...place(position) });
const water = (...paths: LonLat[][]) => buildMeshGraph({
  features: paths.map((coordinates) => ({
    properties: {}, geometry: { type: "LineString", coordinates },
  })),
});
const span = (id: string, position: LonLat, more: Partial<Obstruction> = {}): Obstruction =>
  ({ id, name: `${id} bridge`, ...place(position), clearanceFeet: 60, opens: false, ...more });
const hop = (from: string, to: string, nm: number, via: string[] = []): RouteEdge =>
  ({ from, to, nm, via, hrMin: "1:00", routeUrl: "" });

const [a, b] = [at(0, 0), at(20, 0)];

interface Setup {
  readonly edges: readonly RouteEdge[];
  readonly mesh: ReturnType<typeof water>;
  readonly spans?: readonly Obstruction[];
  readonly waypoints?: readonly Waypoint[];
  readonly others?: readonly Location[];
  readonly mast?: number;
}

const plan = ({ edges, mesh, spans = [], waypoints = [], others = [], mast = 40 }: Setup) => {
  const planner = createComposition({
    locations: [harbour("a", a), harbour("b", b), ...others],
    edges, waypoints, passes: [], windZones: [], obstructions: spans,
  });
  const [day] = planner.planTrip({
    startSlug: "a", firstDestinationSlug: "b", endSlug: null, days: 1,
    range: { minNm: 0, maxNm: 100 }, overrides: new Map(), mastHeightFeet: mast,
  }, mesh);
  return day?.route ?? null;
};
const onlyLeg = (setup: Setup) => plan(setup)?.legs[0];

describe("a leg that names a passage off the shortest line", () => {
  const north = at(10, 4);
  const mesh = water([a, at(10, 0), b], [a, north, b]);
  const waypoints = [{ name: "North Pass", ...place(north) }];

  it("goes through the passage", () => {
    const leg = onlyLeg({ edges: [hop("a", "b", 21, ["North Pass"])], mesh, waypoints });
    expect(leg?.track).toEqual({ source: "mesh", coordinates: [a, north, b] });
  });

  it("finds the order when the names are listed backwards", () => {
    const [first, second] = [at(6, 5), at(14, 5)];
    const leg = onlyLeg({
      edges: [hop("a", "b", 23, ["Second", "First"])],
      mesh: water([a, at(10, 0), b], [a, first, second, b]),
      waypoints: [{ name: "First", ...place(first) }, { name: "Second", ...place(second) }],
    });
    expect(leg?.track?.coordinates).toEqual([a, first, second, b]);
  });

  it("stays approximate when the passage would mean an out-and-back spur", () => {
    const junction = at(10, 0);
    const leg = onlyLeg({
      edges: [hop("a", "b", 24, ["Cove"])],
      mesh: water([a, junction, b], [junction, at(10, 3)]),
      waypoints: [{ name: "Cove", ...place(at(10, 3)) }],
    });
    expect(leg?.track?.source).toBe("approximate");
  });

  it.each([[24, "mesh"], [20, "approximate"]])(
    "takes a longer way out of the passage only within a %s NM leg's limit", (nm, source) => {
      const [junction, cove, round] = [at(10, 0), at(10, 3), at(16, 7)];
      const leg = onlyLeg({
        edges: [hop("a", "b", nm, ["Cove"])],
        mesh: water([a, junction, b], [junction, cove], [cove, round, b]),
        waypoints: [{ name: "Cove", ...place(cove) }],
      });
      expect(leg?.track?.source).toBe(source);
      if (source === "mesh") expect(leg?.track?.coordinates).toEqual([a, junction, cove, round, b]);
    }
  );

  it("stays approximate when the way through is far longer than published", () => {
    const far = at(10, 12);
    const leg = onlyLeg({
      edges: [hop("a", "b", 20, ["Far Pass"])],
      mesh: water([a, at(10, 0), b], [a, far, b]),
      waypoints: [{ name: "Far Pass", ...place(far) }],
    });
    expect(leg?.track?.source).toBe("approximate");
  });
});

describe("a bridge the graph did not put on the leg", () => {
  // The bridge sits 3 NM north of the straight line, beyond the graph's guess.
  const bend = at(10, 3);
  const bridge = span("inner", bend);

  it("is added when the harbour lies behind it", () => {
    const leg = onlyLeg({ edges: [hop("a", "b", 21)], mesh: water([a, bend, b]), spans: [bridge] });
    expect(leg?.track?.source).toBe("mesh");
    expect(leg?.obstructionIds).toEqual(["inner"]);
  });

  it("is avoided when open water fits the published distance about as well", () => {
    const open = at(10, -3.5);
    const leg = onlyLeg({
      edges: [hop("a", "b", 21)], mesh: water([a, bend, b], [a, open, b]), spans: [bridge],
    });
    expect(leg?.track?.coordinates).toEqual([a, open, b]);
    expect(leg?.obstructionIds).toEqual([]);
  });

  it("is accepted when only the way under it matches the published distance", () => {
    const leg = onlyLeg({
      edges: [hop("a", "b", 21)],
      mesh: water([a, bend, b], [a, at(10, -7), b]), spans: [bridge],
    });
    expect(leg?.obstructionIds).toEqual(["inner"]);
  });

  it.each([[57, "mesh"], [58, undefined]])(
    "takes the hop away from a %s ft mast only when it does not fit", (mast, source) => {
      const leg = onlyLeg({
        edges: [hop("a", "b", 21)], mesh: water([a, bend, b]), spans: [bridge], mast,
      });
      expect(leg?.track?.source).toBe(source);
    }
  );

  it("sends a tall mast by other harbours and draws the way it goes", () => {
    const c = at(10, -10);
    const setup = {
      edges: [hop("a", "b", 21), hop("a", "c", 14), hop("c", "b", 14)],
      mesh: water([a, bend, b], [a, c, b]), spans: [bridge], others: [harbour("c", c)],
    };
    expect(plan({ ...setup, mast: 50 })?.legs.map((leg) => leg.to)).toEqual(["b"]);
    const tall = plan({ ...setup, mast: 70 });
    expect(tall?.legs.map((leg) => leg.to)).toEqual(["c", "b"]);
    expect(tall?.legs.flatMap((leg) => leg.obstructionIds)).toEqual([]);
    expect(tall?.legs.map((leg) => leg.track?.source)).toEqual(["mesh", "mesh"]);
  });
});

describe("a bridge the graph put on the leg", () => {
  // 1 NM off the straight line: close enough to guess, too far to be under.
  const near = at(10, 1);

  it("is dropped when it was a guess and the water does not pass it", () => {
    const leg = onlyLeg({
      edges: [hop("a", "b", 20.5)], mesh: water([a, at(10, -1), b]), spans: [span("guess", near)],
    });
    expect(leg?.track?.source).toBe("mesh");
    expect(leg?.obstructionIds).toEqual([]);
  });

  it("is kept when the track is long enough to suggest the tables went under it", () => {
    const leg = onlyLeg({
      edges: [hop("a", "b", 20.5)], mesh: water([a, at(10, -7), b]), spans: [span("guess", near)],
    });
    expect(leg?.track?.source).toBe("approximate");
    expect(leg?.obstructionIds).toEqual(["guess"]);
  });

  it("is passed when the route table names it", () => {
    const leg = onlyLeg({
      edges: [hop("a", "b", 20.5, ["named bridge"])],
      mesh: water([a, at(10, 0), b], [a, near, b]), spans: [span("named", near)],
    });
    expect(leg?.track?.coordinates).toEqual([a, near, b]);
    expect(leg?.obstructionIds).toEqual(["named"]);
  });

  it("counts only the nearer of two spans beside the same island", () => {
    const leg = onlyLeg({
      edges: [hop("a", "b", 20)],
      mesh: water([a, at(10, 0), b]),
      spans: [span("main", at(10, 0)), span("side", at(10, 0.16), { adjacentTo: "main" })],
    });
    expect(leg?.track?.source).toBe("mesh");
    expect(leg?.obstructionIds).toEqual(["main"]);
  });
});

describe("a named pass that the leg does not go through", () => {
  // Both arms run west of the bridge and meet just past it, about 30 m apart
  // and with no shared segment, as separately traced lines do.
  const [south, tip, north] = [at(9, 0.98), at(10.05, 1), at(9, 1.02)];
  const mesh = water([a, south, tip], [tip, north, at(9, 6), at(20, 6), b]);

  it.each([["a", "b"], ["b", "a"]])("does not go under its bridge and back from %s to %s", (from, to) => {
    const planner = createComposition({
      locations: [harbour("a", a), harbour("b", b)], passes: [], windZones: [],
      edges: [hop(from, to, 36, ["Tip"])], waypoints: [{ name: "Tip", ...place(tip) }],
      obstructions: [span("tip", at(10, 1))],
    });
    const [day] = planner.planTrip({
      startSlug: from, firstDestinationSlug: to, endSlug: null, days: 1,
      range: { minNm: 0, maxNm: 100 }, overrides: new Map(), mastHeightFeet: 40,
    }, mesh);
    expect(day?.route?.legs[0]?.track?.source).toBe("approximate");
  });
});

it("offers only stops the mast can reach when changing a day", () => {
  // "low" looks reachable on the graph. On the water a bridge stands in the way.
  const [low, high, bend] = [at(20, 20), at(0, 20), at(30, 10)];
  const planner = createComposition({
    locations: [harbour("a", a), harbour("b", b), harbour("low", low), harbour("high", high)],
    edges: [hop("a", "b", 20), hop("b", "low", 28), hop("b", "high", 28), hop("b", "a", 20)],
    waypoints: [], passes: [], windZones: [], obstructions: [span("inner", bend)],
  });
  const mesh = water([a, b], [b, bend, low], [b, high]);
  const next = (slug: string, mastHeightFeet: number) => planner.nextDestination({
    startSlug: "a", firstDestinationSlug: "b", endSlug: null, days: 2,
    range: { minNm: 0, maxNm: 100 }, overrides: new Map([[2, slug]]), mastHeightFeet,
  }, 2, mesh);
  expect(next("high", 40)).toBe("low");
  expect(next("low", 40)).toBe("high");
  expect(next("high", 70)).toBe("high");
});

it("finds nothing when a closed segment is the only way", () => {
  const middle = { ...place(at(10, 0)), withinNm: 0.25 };
  const search = (avoid: (typeof middle)[]) => constrainedPathCoordinates(
    water([a, at(10, 0), b]), place(a), place(b), { avoid, visit: [] });
  expect(search([])).toEqual([a, at(10, 0), b]);
  expect(search([middle])).toBeNull();
});

it("keeps the marker of every pass inside the network on the water", () => {
  const read = (name: string) => JSON.parse(readFileSync(`public/data/${name}`, "utf8"));
  const { features }: MeshFeatureCollection = read("salish-mesh.json");
  const lines = features.flatMap(({ geometry }) =>
    geometry.type === "LineString" ? [geometry.coordinates.map(([lon, lat]) => ({ lon, lat }))] : []);
  // The network does not reach these two, on the outer coast.
  const outside = new Set(["nakwakto-rapids", "quatsino-narrows"]);
  const passes: TidalPass[] = read("passes.json");
  const adrift = passes.filter((pass) => !outside.has(pass.id) && !lines.some((line) =>
    (projectOntoPolyline(pass, line)?.offsetNm ?? Infinity) <= 0.75));
  expect(adrift.map((pass) => pass.id)).toEqual([]);
});

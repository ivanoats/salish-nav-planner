import type { Location } from "@/domain/location";
import type { RouteEdge } from "@/domain/route";

// Keep explicit marina names when scraping. A reciprocal row often
// says only "Seattle" but links to the same route as the named row.
export function namedSeattleMarina(name: string): string | undefined {
  if (/shilshole/i.test(name)) return "shilshole";
  if (/elliott bay marina/i.test(name)) return "elliott_bay_marina";
  if (/bell (harbor|st\.)/i.test(name)) return "bell_street_marina";
  return undefined;
}

// The cached Seattle table lost the marina in each row's From column.
// The linked route number survives on both the row and its reciprocal.
// Unqualified Seattle uses the table header's position at Bell Harbor.
const shilsholeRoutes = new Set([
  "0003", "0023", "0173", "0233", "0261", "0591", "0602", "0671", "0674",
  "0674a", "0676", "0683", "0694", "0978", "1074", "1108", "1614",
]);

function seattleMarina(routeUrl: string): string {
  const number = /route\.(\d+[a-z]?)\.html$/.exec(routeUrl)?.[1];
  if (number === "0869") return "elliott_bay_marina";
  if (number && shilsholeRoutes.has(number)) return "shilshole";
  return "bell_street_marina";
}

export function resolveSeattleRoutes(
  locations: Location[],
  edges: RouteEdge[],
  namedMarinas?: ReadonlyMap<string, string>
) {
  const slugs = new Set(locations.map(place => place.slug));
  if (!slugs.has("seattle") || !slugs.has("bell_street_marina")) return { locations, edges };

  return {
    locations: locations
      .filter(place => place.slug !== "seattle")
      .map(place => place.slug === "bell_street_marina"
        ? { ...place, name: "Bell Harbor Marina, Seattle" }
        : place),
    edges: edges.flatMap(edge => {
      if (edge.from !== "seattle" && edge.to !== "seattle") return [edge];
      const marina = namedMarinas?.get(edge.routeUrl) ?? seattleMarina(edge.routeUrl);
      const from = edge.from === "seattle" ? marina : edge.from;
      const to = edge.to === "seattle" ? marina : edge.to;
      if (!slugs.has(marina) || from === to) return [];
      return [{ ...edge, from, to }];
    }),
  };
}

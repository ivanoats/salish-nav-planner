import type { MeshGraph } from "@ivanoats/water-routing";
import type { PlannedRoute, RouteLeg } from "@/domain/route";

export type ResolveTrack = (
  route: PlannedRoute,
  mesh: MeshGraph | null,
  mastHeightFeet: number | undefined,
  draftFeet?: number
) => PlannedRoute;

/**
 * Remembers each leg's track. Planning for a tall mast repeats the plan
 * once per hop it has to drop, and most legs recur in every round.
 */
export const rememberTracks = (resolve: ResolveTrack): ResolveTrack => {
  const byMesh = new WeakMap<MeshGraph, Map<string, RouteLeg>>();
  return (route, mesh, mastHeightFeet, draftFeet) => {
    if (mesh === null) return resolve(route, mesh, mastHeightFeet, draftFeet);
    const known = byMesh.get(mesh) ?? new Map<string, RouteLeg>();
    byMesh.set(mesh, known);
    const legs = route.legs.map((leg) => {
      const id = JSON.stringify([mastHeightFeet, draftFeet, leg]);
      const found = known.get(id) ??
        resolve({ ...route, legs: [leg] }, mesh, mastHeightFeet, draftFeet).legs[0] ?? leg;
      known.set(id, found);
      return found;
    });
    return { ...route, legs };
  };
};

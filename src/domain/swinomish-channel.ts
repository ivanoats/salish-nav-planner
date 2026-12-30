import { projectOntoPolyline } from "@ivanoats/water-routing";
import type { RouteLeg } from "./route";
import type { LonLat } from "./route-line";

/** Western limit of the dredged cut (US5SEAPI). */
export const SOUTH_ENTRANCE = { lon: -122.55462, lat: 48.36163 };
/** Where the charted line meets Padilla Bay (US5SEARI). */
const NORTH_END = { lon: -122.55652, lat: 48.51244 };
const LA_CONNER = { slug: "la_conner", lon: -122.4969, lat: 48.40072 };
const IN_CHANNEL_NM = 0.25;

export const passesPoint = (line: readonly LonLat[], point: { lon: number; lat: number }): boolean =>
  line.some(([lon, lat]) => lon === point.lon && lat === point.lat);

/**
 * Whether a mesh line is unusable because it runs through Swinomish Channel
 * off the charted points. An older cached mesh has traced lines here that
 * cross land, and those lines miss the ends of the charted channel.
 */
export const strayFromSwinomishChannel = (
  leg: Pick<RouteLeg, "from" | "to">,
  line: readonly LonLat[]
): boolean => {
  const points = line.map(([lon, lat]) => ({ lon, lat }));
  if ((projectOntoPolyline(LA_CONNER, points)?.offsetNm ?? Infinity) > IN_CHANNEL_NM) return false;
  const ends = [SOUTH_ENTRANCE, NORTH_END].filter((end) => passesPoint(line, end)).length;
  const startsHere = leg.from === LA_CONNER.slug || leg.to === LA_CONNER.slug;
  return ends < (startsHere ? 1 : 2);
};

export interface Coordinates {
  readonly lat: number;
  readonly lon: number;
}

/** [lon, lat] as GeoJSON expects. */
export type LonLat = readonly [number, number];

/** One end of a track. */
export interface Endpoint extends Coordinates {
  /**
   * Where both ends are in `"US"`, the search keeps to the network's
   * `usLines`, if it has any.
   */
  readonly region?: string;
  /**
   * The network must hold this exact position. Otherwise the search starts
   * from the nearest point of the network, up to two miles away.
   */
  readonly exact?: boolean;
}

export const toPoints = (line: readonly LonLat[]): Coordinates[] =>
  line.map(([lon, lat]) => ({ lon, lat }));

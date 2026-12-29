import type { LonLat } from "./types";

/**
 * Port Townsend Canal, drawn from the charts instead of the shoreline raster.
 *
 * The dredged cut is 23 m wide and the raster's cells are 80 m, so the raster
 * closes it. Corridors in Port Townsend Bay and Oak Bay meet its two ends.
 *
 * US5SEALG. Down the middle of the dredged area, which is charted at 3.6 m or
 * more, then through water charted at 9.1 m or more to each end.
 */
export const portTownsendCanal: readonly LonLat[] = [
  [-122.7425, 48.0405],
  [-122.7378, 48.0378],
  [-122.73597, 48.03585],
  [-122.73212, 48.03192],
  [-122.72858, 48.02837],
  [-122.72514, 48.02489],
  [-122.7238, 48.02354],
  [-122.7205, 48.02],
  [-122.7175, 48.014],
];

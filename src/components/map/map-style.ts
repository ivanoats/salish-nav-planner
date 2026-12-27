import type { LayerSpecification, SourceSpecification, StyleSpecification } from "maplibre-gl";
import {
  ROUTE_SOURCE_ID,
  LOCATIONS_SOURCE_ID,
  LOCATIONS_LAYER_ID,
  LOCATION_DOT_COLOR,
  LOCATION_DOT_STROKE_COLOR,
  LOCATION_DOT_RADIUS,
} from "./map-constants";

const openStreetMap: StyleSpecification = {
  version: 8,
  sources: {
    basemap: {
      type: "raster",
      tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
      tileSize: 256,
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
    },
  },
  layers: [{ id: "basemap", type: "raster", source: "basemap" }],
};

const emptyFeatureCollection = (): GeoJSON.FeatureCollection => ({
  type: "FeatureCollection",
  features: [],
});

export function plannerStyle(
  base: StyleSpecification = openStreetMap,
  chartPmtilesUrl?: string
): StyleSpecification {
  const sources: Record<string, SourceSpecification> = {
    ...base.sources,
    [ROUTE_SOURCE_ID]: { type: "geojson", data: emptyFeatureCollection() },
    [LOCATIONS_SOURCE_ID]: { type: "geojson", data: emptyFeatureCollection() },
  };
  const layers: LayerSpecification[] = [...base.layers];

  if (chartPmtilesUrl !== undefined && chartPmtilesUrl !== "") {
    sources.charts = {
      type: "vector",
      url: `pmtiles://${chartPmtilesUrl}`,
      attribution: "CHS ENC via bc-charts-pm",
    };
    layers.push(
      {
        id: "depth_areas",
        type: "fill",
        source: "charts",
        "source-layer": "depth_areas",
        paint: { "fill-color": "#a6cee3", "fill-opacity": 0.5 },
      },
      {
        id: "land_areas",
        type: "fill",
        source: "charts",
        "source-layer": "land_areas",
        paint: { "fill-color": "#f5deb3", "fill-opacity": 0.8 },
      },
      {
        id: "coastline",
        type: "line",
        source: "charts",
        "source-layer": "coastline",
        paint: { "line-color": "#333", "line-width": 1 },
      }
    );
  }

  // Keep the route above the dots, and both above the optional charts.
  layers.push(
    {
      id: LOCATIONS_LAYER_ID,
      type: "circle",
      source: LOCATIONS_SOURCE_ID,
      layout: { visibility: "none" },
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], ...LOCATION_DOT_RADIUS.flat()],
        "circle-color": LOCATION_DOT_COLOR,
        "circle-opacity": 0.85,
        "circle-stroke-width": 1,
        "circle-stroke-color": LOCATION_DOT_STROKE_COLOR,
      },
    },
    {
      id: ROUTE_SOURCE_ID,
      type: "line",
      source: ROUTE_SOURCE_ID,
      filter: ["==", ["get", "approximate"], false],
      layout: { "line-join": "round", "line-cap": "round" },
      paint: {
        // Alternate hue by day parity so consecutive legs stay
        // distinguishable where a multi-day route doubles back on itself.
        "line-color": [
          "case",
          ["==", ["%", ["coalesce", ["get", "day"], 1], 2], 0],
          "#7c3aed",
          "#2563eb",
        ],
        "line-width": 3,
      },
    },
    {
      id: `${ROUTE_SOURCE_ID}-approximate`,
      type: "line",
      source: ROUTE_SOURCE_ID,
      filter: ["==", ["get", "approximate"], true],
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": "#b45309", "line-width": 3, "line-dasharray": [2, 1.5] },
    }
  );

  // Seamap publishes its own initial camera. Leave the viewport to the planner.
  const style = { ...base, sources, layers };
  delete style.center;
  delete style.zoom;
  delete style.bearing;
  delete style.pitch;
  return style;
}

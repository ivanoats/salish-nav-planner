import type { LayerSpecification, Map as MapLibreMap } from "maplibre-gl";
import { LOCATIONS_LAYER_ID, LOCATIONS_SOURCE_ID } from "./map-constants";
import { locationSymbols } from "./location-symbols";

const cluster = ["has", "point_count"] as const;
const iconLayer = "location-icons";
const countLayer = "location-counts";

export const locationLayerIds = [LOCATIONS_LAYER_ID, iconLayer, countLayer];

export function locationLayers(style: CSSStyleDeclaration): LayerSpecification[] {
  const color = (name: string) => style.getPropertyValue("--marker-" + name).trim();
  const shared = { source: LOCATIONS_SOURCE_ID, layout: { visibility: "none" as const } };
  return [
    {
      ...shared,
      id: LOCATIONS_LAYER_ID,
      type: "circle",
      paint: {
        "circle-radius": ["case", [...cluster], 16, 13],
        "circle-color": [
          "case", [...cluster], color("group"),
          ["==", ["get", "symbol"], "anchor"], color("anchor"), color("pin"),
        ],
        "circle-stroke-color": color("ink"),
        "circle-stroke-width": 2,
      },
    },
    {
      ...shared,
      id: iconLayer,
      type: "symbol",
      filter: ["!", [...cluster]],
      layout: {
        ...shared.layout,
        "icon-image": ["get", "symbol"],
        "icon-allow-overlap": true,
      },
    },
    {
      ...shared,
      id: countLayer,
      type: "symbol",
      filter: [...cluster],
      layout: {
        ...shared.layout,
        "text-field": ["get", "point_count_abbreviated"],
        "text-size": 15,
        "text-allow-overlap": true,
      },
      paint: { "text-color": color("ink") },
    },
  ];
}

// Draw each glyph once at double resolution. MapLibre reuses these two
// images across all stops, without a network request or per-stop DOM nodes.
export function addLocationIcons(map: MapLibreMap, ink: string) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 36;
  const context = canvas.getContext("2d");
  if (!context) return;
  context.scale(1.5, 1.5);
  context.strokeStyle = ink;
  context.lineCap = context.lineJoin = "round";
  context.lineWidth = 2.5;
  for (const [id, path] of Object.entries(locationSymbols)) {
    context.clearRect(0, 0, 24, 24);
    context.stroke(new Path2D(path));
    map.addImage(id, context.getImageData(0, 0, 36, 36), { pixelRatio: 2 });
  }
}

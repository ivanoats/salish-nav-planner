import type { Map as MapLibreMap, SymbolLayerSpecification } from "maplibre-gl";
import { LOCATIONS_LAYER_ID, LOCATIONS_SOURCE_ID } from "./map-constants";
import { locationSymbols } from "./location-symbols";

const prefix = "planner-stop-";

export const locationLayer: SymbolLayerSpecification = {
  id: LOCATIONS_LAYER_ID,
  type: "symbol",
  source: LOCATIONS_SOURCE_ID,
  layout: {
    visibility: "none",
    "icon-image": [
      "concat", prefix, ["to-string", ["coalesce", ["get", "point_count"], ["get", "symbol"]]],
    ],
    "icon-allow-overlap": true,
    "icon-ignore-placement": true,
  },
};

// Draw each distinct symbol once per style, only when requested. The counts
// stay independent of the provider's font server and are rebuilt on swaps.
export function registerLocationIcons(map: MapLibreMap) {
  const style = getComputedStyle(map.getContainer());
  const color = (name: string) => style.getPropertyValue("--marker-" + name).trim();
  map.setMissingStyleImageResolver((id) => {
    if (!id.startsWith(prefix)) return;
    const key = id.slice(prefix.length);
    const icon = key === "pin" || key === "anchor" ? key : null;
    const size = icon ? 30 : 36;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size * 2;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(2, 2);
    ctx.translate(size / 2, size / 2);
    ctx.fillStyle = color(icon ?? "group");
    ctx.strokeStyle = color("ink");
    ctx.lineWidth = 2;
    ctx.arc(0, 0, size / 2 - 1, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();
    if (icon) {
      ctx.scale(.75, .75);
      ctx.translate(-12, -12);
      ctx.lineCap = ctx.lineJoin = "round";
      ctx.lineWidth = 2.5;
      ctx.stroke(new Path2D(locationSymbols[icon]));
    } else {
      ctx.fillStyle = color("ink");
      ctx.font = `600 14px ${style.fontFamily}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(key, 0, 1, size - 8);
    }
    map.addImage(id, ctx.getImageData(0, 0, canvas.width, canvas.height), { pixelRatio: 2 });
  });
}

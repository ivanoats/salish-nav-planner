import type { StyleSpecification } from "maplibre-gl";
import { expect, it } from "vitest";
import { plannerStyle } from "./map-style";

it("preserves provider assets and stacks local charts and planner layers above the basemap", () => {
  const provider: StyleSpecification = {
    version: 8,
    center: [10, 56],
    zoom: 13,
    sprite: "https://example.org/sprites",
    glyphs: "https://example.org/fonts/{fontstack}/{range}.pbf",
    sources: { seamap: { type: "vector", url: "https://example.org/tiles.json" } },
    layers: [{ id: "sea", type: "fill", source: "seamap", "source-layer": "water" }],
  };
  const style = plannerStyle(provider, "http://localhost:8080/local.pmtiles");
  expect(style.center).toBeUndefined();
  expect(style.zoom).toBeUndefined();
  expect(style.glyphs).toBe(provider.glyphs);
  expect(style.sprite).toBe(provider.sprite);
  expect(style.sources.seamap).toEqual(provider.sources.seamap);
  expect(style.sources.charts).toMatchObject({ url: "pmtiles://http://localhost:8080/local.pmtiles" });
  expect(style.layers.map(({ id }) => id)).toEqual([
    "sea", "depth_areas", "land_areas", "coastline", "all-locations-circles",
    "planned-route", "planned-route-approximate",
  ]);
  expect(provider.layers).toHaveLength(1);
  expect(plannerStyle().sources.charts).toBeUndefined();
});

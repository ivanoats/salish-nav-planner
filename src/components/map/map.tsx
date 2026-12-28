"use client";

import {
  addProtocol,
  GeoJSONSource,
  LngLatBounds,
  Map as MapLibreMap,
  Marker,
  NavigationControl,
  Popup,
  setWorkerUrl,
  type LayerSpecification,
  type SourceSpecification,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { Protocol } from "pmtiles";
import { useEffect, useRef, useState } from "react";
import { endpointName, type Location } from "@/domain/location";
import type { TripDay } from "@/domain/trip";

import {
  SALISH_SEA_CENTER,
  SALISH_SEA_ZOOM,
  ROUTE_SOURCE_ID,
  START_MARKER_COLOR,
  DEST_MARKER_COLOR,
  STOPOVER_MARKER_COLOR,
  FIT_BOUNDS_PADDING,
  FIT_BOUNDS_MAX_ZOOM,
  FIT_BOUNDS_DURATION,
  LOCATIONS_SOURCE_ID,
  LOCATIONS_LAYER_ID,
} from "./map-constants";

import { locationSymbol } from "./location-symbols";
import { addLocationIcons, locationLayerIds, locationLayers } from "./location-layers";

interface MapProps {
  readonly onStart: (slug: string) => void;
  readonly onDestination: (slug: string) => void;
  readonly locations: readonly Location[];
  /** Every overnight stop in order, starting with the trip's origin. */
  readonly stopLocations: readonly Location[];
  readonly tripDays: readonly TripDay[];
  /** Whether to display the location layer in the dataset. */
  readonly showAllLocations: boolean;
  /** Optional local-only chart overlay — see README for how to set this up. */
  readonly chartPmtilesUrl?: string;
}

let protocolRegistered = false;
const ensurePmtilesProtocol = () => {
  if (protocolRegistered) return;
  const protocol = new Protocol();
  addProtocol("pmtiles", protocol.tile);
  protocolRegistered = true;
};

/**
 * maplibre-gl otherwise derives its worker URL from `import.meta.url` at
 * runtime, which under Turbopack points at a chunk path that is never
 * emitted — the worker 404s and every GeoJSON source stays unparsed, so
 * vector layers silently never draw. `scripts/copy-maplibre-worker.mjs`
 * stages the worker here on install/dev/build.
 */
let workerUrlSet = false;
const ensureWorkerUrl = () => {
  if (workerUrlSet) return;
  setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");
  workerUrlSet = true;
};

const emptyFeatureCollection = (): GeoJSON.FeatureCollection => ({
  type: "FeatureCollection",
  features: [],
});

export function MapView({
  locations,
  stopLocations,
  tripDays,
  showAllLocations,
  onStart,
  onDestination,
  chartPmtilesUrl,
}: MapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markersRef = useRef<Marker[]>([]);
  const locationPopupRef = useRef<Popup | null>(null);
  const [styleLoaded, setStyleLoaded] = useState(false);

  useEffect(() => {
    // `undefined` rather than a bare `return`, so this path and the cleanup
    // returned below agree about returning a value. Not `null`: React checks
    // for a function and warns on anything else it is handed.
    if (containerRef.current === null || mapRef.current !== null) return undefined;
    ensureWorkerUrl();
    ensurePmtilesProtocol();

    const sources: Record<string, SourceSpecification> = {
      basemap: {
        type: "raster",
        tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
        tileSize: 256,
        attribution: "© OpenStreetMap contributors",
      },
      [ROUTE_SOURCE_ID]: { type: "geojson", data: emptyFeatureCollection() },
      [LOCATIONS_SOURCE_ID]: {
        type: "geojson",
        data: emptyFeatureCollection(),
        cluster: true,
        clusterRadius: 30,
        clusterMaxZoom: 12,
      },
    };
    const layers: LayerSpecification[] = [{ id: "basemap", type: "raster", source: "basemap" }];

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

    // Keep the route on top of all location symbols.
    const style = getComputedStyle(containerRef.current);
    layers.push(
      ...locationLayers(style),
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

    const map = new MapLibreMap({
      container: containerRef.current,
      center: [SALISH_SEA_CENTER[0], SALISH_SEA_CENTER[1]],
      zoom: SALISH_SEA_ZOOM,
      style: { version: 8, sources, layers },
    });
    map.addControl(new NavigationControl());

    map.on("click", LOCATIONS_LAYER_ID, async (event) => {
      // DOM route markers handle their own clicks above the canvas.
      if (event.originalEvent.target !== map.getCanvas()) return;
      const feature = event.features?.[0];
      if (feature?.geometry.type !== "Point") return;
      const [lon, lat] = feature.geometry.coordinates;
      if (lon === undefined || lat === undefined) return;
      locationPopupRef.current?.remove();

      const { cluster_id, slug, name } = feature.properties;
      if (cluster_id !== undefined) {
        const source = map.getSource<GeoJSONSource>(LOCATIONS_SOURCE_ID);
        if (!source) return;
        const zoom = await source.getClusterExpansionZoom(cluster_id);
        if (mapRef.current === map) map.easeTo({ center: [lon, lat], zoom });
        return;
      }

      const content = document.createElement("div");
      content.className = "stop-popup";
      const title = document.createElement("strong");
      title.textContent = name;
      content.append(title);
      const popup = new Popup({ offset: 16 });
      for (const [label, select] of [
        ["Set start", onStart],
        ["Set destination", onDestination],
      ] as const) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = label;
        button.onclick = () => {
          select(slug);
          popup.remove();
        };
        content.append(button);
      }
      locationPopupRef.current = popup.setLngLat([lon, lat]).setDOMContent(content).addTo(map);
    });
    map.on("mouseenter", LOCATIONS_LAYER_ID, () => {
      map.getCanvas().style.cursor = "pointer";
    });
    map.on("mouseleave", LOCATIONS_LAYER_ID, () => {
      map.getCanvas().style.cursor = "";
    });

    mapRef.current = map;
    // "style.load" fires once sources/layers are queryable, without
    // waiting on tile network requests to finish — unlike "load", which
    // waits for the first visually-complete render (all initial tiles
    // fetched). Gating on "load" left the route line stuck unset
    // whenever a basemap/chart tile was slow or unreachable.
    setStyleLoaded(Boolean(map.isStyleLoaded()));
    map.on("style.load", () => {
      addLocationIcons(map, style.getPropertyValue("--marker-ink").trim());
      setStyleLoaded(true);
    });
    // Exposed for e2e/manual debugging, mirrors the window.__ndwtMap pattern.
    (window as unknown as { __navPlannerMap?: MapLibreMap }).__navPlannerMap = map;

    return () => {
      locationPopupRef.current?.remove();
      locationPopupRef.current = null;
      map.remove();
      mapRef.current = null;
      setStyleLoaded(false);
    };
  }, [chartPmtilesUrl, onStart, onDestination]);

  // Every location in the dataset, as one GeoJSON source rather than 200-odd
  // DOM markers — the marker-per-location approach costs an element and a
  // per-frame reprojection each, and stutters badly while panning.
  useEffect(() => {
    const map = mapRef.current;
    if (map === null || !styleLoaded) return;

    const source = map.getSource<GeoJSONSource>(LOCATIONS_SOURCE_ID);
    if (source === undefined) return;

    // A planned marker replaces the generic symbol at that position.
    // Some names (Bellingham and Squalicum) share one approach.
    const available = locations.filter((location) =>
      !stopLocations.some((stop) => stop.lat === location.lat && stop.lon === location.lon)
    );
    source.setData({
      type: "FeatureCollection",
      features: available.map((location) => ({
        type: "Feature",
        properties: {
          slug: location.slug,
          name: endpointName(location),
          region: location.region,
          symbol: locationSymbol(location),
        },
        geometry: { type: "Point", coordinates: [location.lon, location.lat] },
      })),
    });
  }, [locations, stopLocations, styleLoaded]);

  // Toggling visibility keeps the parsed source and its tiles warm, so
  // switching back on is instant — cheaper than adding and removing the layer.
  useEffect(() => {
    const map = mapRef.current;
    if (map === null || !styleLoaded) return;
    if (map.getLayer(LOCATIONS_LAYER_ID) === undefined) return;

    for (const id of locationLayerIds) {
      map.setLayoutProperty(id, "visibility", showAllLocations ? "visible" : "none");
    }

    // A popup left open over a hidden layer points at nothing.
    if (!showAllLocations) {
      locationPopupRef.current?.remove();
      locationPopupRef.current = null;
    }
  }, [showAllLocations, styleLoaded]);

  // Stop markers: green for the trip's origin, red for its final stop,
  // amber for the overnight stops in between.
  useEffect(() => {
    const map = mapRef.current;
    if (map === null) return;

    for (const marker of markersRef.current) marker.remove();
    markersRef.current = [];

    stopLocations.forEach((stop, index) => {
      const isFirst = index === 0;
      const isLast = index === stopLocations.length - 1;
      const color = isFirst
        ? START_MARKER_COLOR
        : isLast
          ? DEST_MARKER_COLOR
          : STOPOVER_MARKER_COLOR;
      const label = isFirst ? "Start" : `Night ${index}`;

      const description = `${label} — ${endpointName(stop)}`;
      const marker = new Marker({ color })
        .setLngLat([stop.lon, stop.lat])
        .setPopup(new Popup().setText(description))
        .addTo(map);
      marker.getElement().setAttribute("aria-label", description);
      markersRef.current.push(marker);
    });
  }, [stopLocations]);

  // Route line + fit bounds. Gated on `styleLoaded` state (set once via
  // the map's "load" event in the creation effect above) rather than
  // checking `map.isStyleLoaded()` here directly — that check plus a
  // one-shot `map.once("load", ...)` listener races when the route
  // prop changes before the initial style finishes loading: the
  // listener registered on an earlier run can miss an already-fired
  // "load" event, silently dropping the route line.
  useEffect(() => {
    const map = mapRef.current;
    if (map === null || !styleLoaded) return;

    const source = map.getSource<GeoJSONSource>(ROUTE_SOURCE_ID);
    if (source === undefined) return;

    const allCoordinates: [number, number][] = [];
    const features: GeoJSON.Feature<GeoJSON.LineString>[] = [];

    for (const day of tripDays) {
      for (const leg of day.route?.legs ?? []) {
        if (leg.track === undefined || leg.track.coordinates.length < 2) continue;
        const coordinates = leg.track.coordinates.map(([lon, lat]) => [lon, lat] as [number, number]);
        allCoordinates.push(...coordinates);
        features.push({
          type: "Feature",
          properties: { day: day.dayNumber, approximate: leg.track.source === "approximate" },
          geometry: { type: "LineString", coordinates },
        });
      }
    }

    source.setData({ type: "FeatureCollection", features });

    const [first, ...rest] = allCoordinates;
    if (first !== undefined) {
      const bounds = rest.reduce(
        (b, coord) => b.extend(coord),
        new LngLatBounds(first, first)
      );
      map.fitBounds(bounds, { padding: FIT_BOUNDS_PADDING, maxZoom: FIT_BOUNDS_MAX_ZOOM, duration: FIT_BOUNDS_DURATION });
    }
  }, [tripDays, styleLoaded]);

  return <div ref={containerRef} style={{ width: "100%", height: "100%" }} />;
}

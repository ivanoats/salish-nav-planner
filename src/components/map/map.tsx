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
  type ErrorEvent as MapErrorEvent,
  type StyleSpecification,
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
import { plannerStyle } from "./map-style";
import { locationSymbol } from "./location-symbols";
import { registerLocationIcons } from "./location-layers";

interface MapProps {
  readonly onStart: (slug: string) => void;
  readonly onDestination: (slug: string) => void;
  readonly seamap?: StyleSpecification | "loading";
  readonly onSeamapError: () => void;
  readonly onSeamapDataError: () => void;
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

export function MapView({
  seamap,
  onSeamapError,
  onSeamapDataError,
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
  const [styleRevision, setStyleRevision] = useState(0);
  const fittedTrip = useRef<readonly TripDay[]>(null);

  useEffect(() => {
    // `undefined` rather than a bare `return`, so this path and the cleanup
    // returned below agree about returning a value. Not `null`: React checks
    // for a function and warns on anything else it is handed.
    if (containerRef.current === null || mapRef.current !== null) return undefined;
    ensureWorkerUrl();
    ensurePmtilesProtocol();

    const map = new MapLibreMap({
      container: containerRef.current,
      center: [SALISH_SEA_CENTER[0], SALISH_SEA_CENTER[1]],
      zoom: SALISH_SEA_ZOOM,
    });
    map.addControl(new NavigationControl());
    registerLocationIcons(map);

    map.on("click", LOCATIONS_LAYER_ID, async (event) => {
      // DOM route markers handle their own clicks above the canvas.
      if (event.originalEvent.target !== map.getCanvas()) return;
      const feature = event.features?.[0];
      if (feature?.geometry.type !== "Point") return;
      const [lon, lat] = feature.geometry.coordinates;
      if (lon === undefined || lat === undefined) return;
      locationPopupRef.current?.remove();

      const { cluster_id } = feature.properties;
      if (cluster_id !== undefined) {
        const source = map.getSource<GeoJSONSource>(LOCATIONS_SOURCE_ID);
        if (!source) return;
        const zoom = await source.getClusterExpansionZoom(cluster_id);
        if (mapRef.current === map) map.easeTo({ center: [lon, lat], zoom });
        return;
      }

      // Bellingham and Squalicum Harbor share one planning point, so their
      // icons stack exactly. Offer every stop at the selected position.
      const stops = new Map<string, string>();
      for (const { geometry, properties } of event.features ?? []) {
        if (geometry.type !== "Point" || properties.slug === undefined) continue;
        if (geometry.coordinates[0] === lon && geometry.coordinates[1] === lat) {
          stops.set(properties.slug, properties.name);
        }
      }

      const content = document.createElement("div");
      const popup = new Popup({ offset: 16 });
      for (const [slug, name] of stops) {
        const group = document.createElement("div");
        group.className = "stop-popup";
        group.setAttribute("role", "group");
        group.setAttribute("aria-label", name);
        const title = document.createElement("strong");
        title.textContent = name;
        group.append(title);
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
          group.append(button);
        }
        content.append(group);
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
    // Each style swap creates fresh GeoJSON sources. Repopulate them as soon
    // as the style is ready, without waiting on basemap tiles.
    map.on("style.load", () => setStyleRevision((revision) => revision + 1));
    // Exposed for e2e/manual debugging, mirrors the window.__ndwtMap pattern.
    (window as unknown as { __navPlannerMap?: MapLibreMap }).__navPlannerMap = map;

    return () => {
      locationPopupRef.current?.remove();
      locationPopupRef.current = null;
      map.remove();
      mapRef.current = null;
    };
  }, [onStart, onDestination]);

  useEffect(() => {
    const map = mapRef.current;
    // Avoid fetching OSM tiles on startup. On retry, leave the fallback visible.
    if (!map || seamap === "loading") return;
    // Full replacement also resets sprites and glyphs when returning to OSM.
    // A rejected style needs a fallback. Individual source errors can
    // leave gaps in the map, so warn without switching the basemap.
    let styleLoaded = false;
    const loaded = () => { styleLoaded = true; };
    const handleError = (event: MapErrorEvent) => {
      if ("sourceId" in event && typeof event.sourceId === "string") {
        if (seamap && Object.hasOwn(seamap.sources, event.sourceId)) {
          onSeamapDataError();
          return;
        }
      } else if (!styleLoaded) {
        onSeamapError();
        return;
      } else {
        // Sprite and glyph failures carry no source ID but still leave
        // seamarks or labels off the map.
        onSeamapDataError();
      }
      // MapLibre only logs unhandled errors when there are no listeners.
      console.error(event.error);
    };
    if (seamap) {
      map.on("error", handleError);
      map.once("style.load", loaded);
    }
    map.setStyle(plannerStyle(seamap, chartPmtilesUrl), { diff: false });
    return () => {
      map.off("error", handleError);
      map.off("style.load", loaded);
    };
  }, [seamap, chartPmtilesUrl, onSeamapError, onSeamapDataError]);

  // Every location in the dataset, as one GeoJSON source rather than 200-odd
  // DOM markers — the marker-per-location approach costs an element and a
  // per-frame reprojection each, and stutters badly while panning.
  useEffect(() => {
    const map = mapRef.current;
    if (map === null || !styleRevision) return;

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
  }, [locations, stopLocations, styleRevision]);

  // Toggling visibility keeps the parsed source and its tiles warm, so
  // switching back on is instant — cheaper than adding and removing the layer.
  useEffect(() => {
    const map = mapRef.current;
    if (map === null || !styleRevision) return;
    if (map.getLayer(LOCATIONS_LAYER_ID) === undefined) return;

    map.setLayoutProperty(LOCATIONS_LAYER_ID, "visibility", showAllLocations ? "visible" : "none");

    // A popup left open over a hidden layer points at nothing.
    if (!showAllLocations) {
      locationPopupRef.current?.remove();
      locationPopupRef.current = null;
    }
  }, [showAllLocations, styleRevision]);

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

  // Restore the route on each style load, but only fit a new trip.
  useEffect(() => {
    const map = mapRef.current;
    if (map === null || !styleRevision) return;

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
    if (first !== undefined && fittedTrip.current !== tripDays) {
      fittedTrip.current = tripDays;
      const bounds = rest.reduce(
        (b, coord) => b.extend(coord),
        new LngLatBounds(first, first)
      );
      map.fitBounds(bounds, { padding: FIT_BOUNDS_PADDING, maxZoom: FIT_BOUNDS_MAX_ZOOM, duration: FIT_BOUNDS_DURATION });
    }
  }, [tripDays, styleRevision]);

  return <div ref={containerRef} style={{ width: "100%", height: "100%" }} />;
}

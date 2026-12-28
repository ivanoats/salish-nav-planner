"use client";

import dynamic from "next/dynamic";
import type { StyleSpecification } from "maplibre-gl";
import { useCallback, useEffect, useState } from "react";
import { css } from "styled-system/css";
import type { Location } from "@/domain/location";
import type { TripDay } from "@/domain/trip";

// maplibre-gl touches `window` at import time — keep this client-only.
const MapView = dynamic(() => import("./map").then((m) => m.MapView), {
  ssr: false,
  loading: () => (
    <div
      className={css({
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        color: "ink.muted",
        fontSize: "bodySm", lineHeight: "bodySm",
      })}
    >
      Loading map…
    </div>
  ),
});

interface MapAppProps {
  readonly onStart: (slug: string) => void;
  readonly onDestination: (slug: string) => void;
  readonly locations: readonly Location[];
  readonly stopLocations: readonly Location[];
  readonly tripDays: readonly TripDay[];
  readonly chartPmtilesUrl?: string;
}

const SEAMAP_URL = "https://tiles.openwaters.io/seamap/style.json";

async function fetchSeamap(signal: AbortSignal): Promise<StyleSpecification> {
  const response = await fetch(SEAMAP_URL, { signal });
  if (!response.ok) throw new Error(`Seamap returned ${response.status}`);
  const style = await response.json();
  if (style?.version !== 8 || !style.sources || !Array.isArray(style.layers) || !style.layers.length) {
    throw new Error("Invalid Seamap style");
  }
  return style;
}

type Basemap = "osm" | "loading" | "failed" | StyleSpecification;

export function MapApp({ locations, ...rest }: MapAppProps) {
  // A shared itinerary opens with only its own stops in view.
  const [showAllLocations, setShowAllLocations] = useState(rest.stopLocations.length === 0);

  const [basemap, setBasemap] = useState<Basemap>("loading");
  const [dataFailed, setDataFailed] = useState(false);
  const warnDataFailed = useCallback(() => setDataFailed(true), []);
  const fallback = useCallback(() => setBasemap("failed"), []);
  const seamap = typeof basemap === "object" ? basemap : undefined;

  // Keep the current map usable until the requested style arrives. Cancel
  // stale responses if the user switches back or leaves the page.
  useEffect(() => {
    if (basemap !== "loading") return;
    const request = new AbortController();
    // Older Safari lacks AbortSignal.any. A timeout should show the
    // fallback, while a deliberate switch back to OSM should stay silent.
    let cancelled = false;
    const timer = window.setTimeout(() => request.abort(), 12000);
    fetchSeamap(request.signal).then(
      (style) => { if (!cancelled) setBasemap(style); },
      () => { if (!cancelled) fallback(); }
    ).finally(() => window.clearTimeout(timer));
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      request.abort();
    };
  }, [basemap, fallback]);

  return (
    <div className="planner-map">
      <div className="map-tools">
        <label>
          <span>Basemap</span>
          <select
            aria-label="Basemap"
            value={seamap || basemap === "loading" ? "seamap" : "osm"}
            onChange={(e) => {
              setDataFailed(false);
              setBasemap(e.target.value === "seamap" ? "loading" : "osm");
            }}
          >
            <option value="seamap">Seamap (nautical)</option>
            <option value="osm">OpenStreetMap</option>
          </select>
        </label>
        {locations.length > 0 && (
          <label>
            <input
              type="checkbox"
              aria-label={`Show all ${locations.length} locations`}
              checked={showAllLocations}
              onChange={(e) => setShowAllLocations(e.target.checked)}
            />
            <span>Show all</span> {locations.length} locations
          </label>
        )}
        {basemap === "loading" && <p role="status">Loading Seamap…</p>}
        {basemap === "failed" && <p role="alert">Seamap unavailable. Using OpenStreetMap.</p>}
        {seamap && (
          <div className="chart-note">
            {dataFailed && <p role="alert">Some Seamap data failed to load.</p>}
            <p>Approximate depths. Not for navigation.</p>
            <a href="https://openwaters.io/charts/seamap/">© Open Waters: Seamap</a>
            <a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL</a>
          </div>
        )}
      </div>
      <MapView
        locations={locations}
        showAllLocations={showAllLocations}
        seamap={basemap === "loading" ? "loading" : seamap}
        onSeamapError={fallback}
        onSeamapDataError={warnDataFailed}
        {...rest}
      />
    </div>
  );
}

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
  // Off by default: the planned route is what the map is for, and a scatter of
  // every harbour in the Salish Sea over the top of it buries the answer.
  const [showAllLocations, setShowAllLocations] = useState(false);

  const [basemap, setBasemap] = useState<Basemap>("osm");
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
    <div className={css({ position: "relative", width: "100%", height: "100%" })}>
      <MapView
        locations={locations}
        showAllLocations={showAllLocations}
        seamap={seamap}
        onSeamapError={fallback}
        onSeamapDataError={warnDataFailed}
        {...rest}
      />
      <div
        className={css({
          position: "absolute", top: "2", left: "2", zIndex: 1,
          maxWidth: "calc(100% - 64px)",
          display: "grid", gap: "2", paddingX: "3", paddingY: "2",
          fontSize: "bodySm", lineHeight: "bodySm",
          borderWidth: "1px", borderColor: "border.control", borderRadius: "md",
          backgroundColor: "surface.200", boxShadow: "sm",
        })}
      >
        <label className={css({ display: "flex", alignItems: "center", gap: "2" })}>
          Basemap
          <select
            value={seamap || basemap === "loading" ? "seamap" : "osm"}
            onChange={(e) => {
              setDataFailed(false);
              setBasemap(e.target.value === "seamap" ? "loading" : "osm");
            }}
            className={css({
              flex: "1", cursor: "pointer", padding: "1", borderRadius: "sm",
              borderWidth: "1px", borderColor: "border.control", backgroundColor: "surface.100",
            })}
          >
            <option value="osm">OpenStreetMap</option>
            <option value="seamap">Seamap (nautical)</option>
          </select>
        </label>
        {basemap === "loading" && <p role="status">Loading Seamap…</p>}
        {basemap === "failed" && <p role="alert">Seamap unavailable. Using OpenStreetMap.</p>}
        {seamap && (
          <div className={css({ fontSize: "label", lineHeight: "label" })}>
            {dataFailed && <p role="alert">Some Seamap data failed to load.</p>}
            <p>Approximate depths. Not for navigation.</p>
            <a href="https://openwaters.io/charts/seamap/">© Open Waters: Seamap</a>
            {" · "}
            <a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL</a>
          </div>
        )}
        {locations.length > 0 && (
          <label className={css({ display: "flex", alignItems: "center", gap: "2", cursor: "pointer" })}>
            <input
              type="checkbox"
              checked={showAllLocations}
              onChange={(e) => setShowAllLocations(e.target.checked)}
              className={css({ cursor: "pointer", accentColor: "accent" })}
            />
            Show all {locations.length} locations
          </label>
        )}
      </div>
    </div>
  );
}

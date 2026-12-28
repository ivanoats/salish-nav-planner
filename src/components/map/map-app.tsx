"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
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

export function MapApp({ locations, ...rest }: MapAppProps) {
  // A shared itinerary opens with only its own stops in view.
  const [showAllLocations, setShowAllLocations] = useState(rest.stopLocations.length === 0);

  return (
    <div className="planner-map">
      <MapView locations={locations} showAllLocations={showAllLocations} {...rest} />
      {locations.length === 0 ? null : (
        <label className="map-toggle">
          <input
            type="checkbox"
            checked={showAllLocations}
            onChange={(e) => setShowAllLocations(e.target.checked)}
          />
          Show all {locations.length} locations
        </label>
      )}
    </div>
  );
}

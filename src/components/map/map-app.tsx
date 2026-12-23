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
  readonly locations: readonly Location[];
  readonly stopLocations: readonly Location[];
  readonly tripDays: readonly TripDay[];
  readonly chartPmtilesUrl?: string;
}

export function MapApp({ locations, ...rest }: MapAppProps) {
  // Off by default: the planned route is what the map is for, and a scatter of
  // every harbour in the Salish Sea over the top of it buries the answer.
  const [showAllLocations, setShowAllLocations] = useState(false);

  return (
    <div className={css({ position: "relative", width: "100%", height: "100%" })}>
      <MapView locations={locations} showAllLocations={showAllLocations} {...rest} />

      {/* Top-left: maplibre's own zoom controls own the top-right corner.
          Hidden with no dataset — a switch that reveals nothing reads as
          broken, and `ALLOW_EMPTY_DATASET` builds have no locations at all. */}
      {locations.length === 0 ? null : (
        <label
          className={css({
            position: "absolute",
            top: "2",
            left: "2",
            zIndex: 1,
            display: "flex",
            alignItems: "center",
            gap: "2",
            paddingX: "3",
            paddingY: "2",
            fontSize: "bodySm", lineHeight: "bodySm",
            cursor: "pointer",
            borderWidth: "1px",
            borderColor: "border.control",
            borderRadius: "md",
            backgroundColor: "surface.200",
            boxShadow: "sm",
            _hover: { borderColor: "accent" },
          })}
        >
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
  );
}

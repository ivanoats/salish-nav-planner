"use client";

import { useEffect, useMemo, useState } from "react";
import { css } from "styled-system/css";
import { stack } from "styled-system/patterns";
import { createComposition } from "@/composition-root";
import { LocationPicker } from "@/components/panels/location-picker";
import { RouteSummaryPanel } from "@/components/panels/route-summary-panel";
import { TripControls } from "@/components/panels/trip-controls";
import { DayItinerary } from "@/components/panels/day-itinerary";
import { MapApp } from "@/components/map/map-app";
import { PrintButton } from "@/components/panels/print-button";
import { DownloadGpx } from "@/components/panels/download-gpx";
import {
  SharedTripWarning,
  ShareRouteControls,
} from "@/components/panels/share-route-controls";
import { useTripPlan } from "@/components/use-trip-plan";
import {
  sharedTripStateFromPlan,
  useShareableTripUrl,
} from "@/components/use-shareable-trip-url";
import type {
  SharedTripIssue,
  SharedTripState,
} from "@/application/shareable-trip-url";
import { buildGpxExport } from "@/application/gpx-export";
import { isTripStop, type Location, type Waypoint } from "@/domain/location";
import { buildMeshGraph, type MeshFeatureCollection, type MeshGraph } from "@/domain/mesh-route";
import type { Obstruction } from "@/domain/obstruction";
import type { TidalPass } from "@/domain/pass";
import type { RouteEdge } from "@/domain/route";
import type { WindZone } from "@/domain/wind-zone";

interface PlannerShellProps {
  readonly locations: readonly Location[];
  readonly edges: readonly RouteEdge[];
  readonly waypoints: readonly Waypoint[];
  readonly passes: readonly TidalPass[];
  readonly windZones: readonly WindZone[];
  readonly obstructions: readonly Obstruction[];
  readonly chartPmtilesUrl?: string;
  readonly gpxExportEnabled: boolean;
  readonly initialTripState: SharedTripState | null;
  readonly sharedTripIssues: readonly SharedTripIssue[];
  readonly hasIncomingSharedTrip: boolean;
}

export function PlannerShell({
  locations,
  edges,
  waypoints,
  passes,
  windZones,
  obstructions,
  chartPmtilesUrl,
  gpxExportEnabled,
  initialTripState,
  sharedTripIssues,
  hasIncomingSharedTrip,
}: PlannerShellProps) {
  const composition = useMemo(
    () => createComposition({ locations, edges, waypoints, passes, windZones, obstructions }),
    [locations, edges, waypoints, passes, windZones, obstructions]
  );

  const [mesh, setMesh] = useState<MeshGraph | null>(null);
  const [meshFailed, setMeshFailed] = useState(false);
  const trip = useTripPlan(composition, initialTripState, mesh);
  const sharedTripState = sharedTripStateFromPlan(trip);
  useShareableTripUrl(sharedTripState, hasIncomingSharedTrip);

  const hasRoutes = trip.tripDays.some((day) => day.route !== null);
  useEffect(() => {
    let cancelLoad: (() => void) | undefined;
    if (hasRoutes && mesh === null) {
      const controller = new AbortController();

      const load = async () => {
        setMeshFailed(false);
        const response = await fetch("/data/salish-mesh.json", { signal: controller.signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const collection: MeshFeatureCollection = await response.json();
        if (!controller.signal.aborted) setMesh(buildMeshGraph(collection));
      };

      load().catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setMeshFailed(true);
          console.warn("[planner] Navigation mesh unavailable.", error);
        }
      });
      cancelLoad = () => controller.abort();
    }
    return cancelLoad;
  }, [hasRoutes, mesh]);

  const selectableStops = useMemo(
    () => locations.filter((location) => isTripStop(location.slug)),
    [locations]
  );
  const locationsBySlug = useMemo(
    () => new Map(locations.map((l) => [l.slug, l] as const)),
    [locations]
  );

  const gpx = useMemo(() => {
    if (!gpxExportEnabled) return null;
    const geometry = mesh !== null ? "ready" : meshFailed ? "unavailable" : "loading";
    return buildGpxExport(trip.tripDays, locationsBySlug, geometry);
  }, [gpxExportEnabled, trip.tripDays, locationsBySlug, mesh, meshFailed]);

  const stopLocations = useMemo(
    () =>
      trip.stopSlugs
        .map((slug) => locationsBySlug.get(slug))
        .filter((l): l is Location => l !== undefined),
    [trip.stopSlugs, locationsBySlug]
  );

  const hasStartAndFirstStop =
    trip.startSlug !== null && trip.firstDestinationSlug !== null;

  return (
    <div
      className={css({
        display: "flex",
        flexDirection: { base: "column", md: "row" },
        height: "100dvh",
      })}
    >
      <aside
        aria-label="Trip planner controls"
        data-print-sidebar
        className={css({
          width: { base: "100%", md: "384px" },
          flexShrink: 0,
          display: "flex",
          flexDirection: "column",
          gap: "4",
          padding: "4",
          overflowY: "auto",
          // Raised surface: Verdant verifies its status text colours on this one.
          backgroundColor: "surface.200",
          borderRightWidth: { md: "1px" },
          borderColor: "border",
        })}
      >
        <div>
          <h1 className={css({ fontSize: "displaySm", lineHeight: "displaySm", fontWeight: "700" })}>Salish Sea Nav Planner</h1>
          <p className={css({ fontSize: "label", lineHeight: "label", color: "ink.muted" })}>
            Trip-planning aid, sourced from nwcruising.net distance tables. Not for navigation.
          </p>
        </div>

        <SharedTripWarning issues={sharedTripIssues} />

        <div data-print-hide>
          <TripControls
          days={trip.days}
          minHours={trip.minHours}
          maxHours={trip.maxHours}
          minNm={trip.minNm}
          maxNm={trip.maxNm}
          speedKnots={trip.speedKnots}
          roundTrip={trip.roundTrip}
          startDate={trip.startDate}
          departureMinutes={trip.departureMinutes}
          mastHeightFeet={trip.mastHeightFeet}
          windAware={trip.windAware}
          hasWind={trip.hasWind}
          windStatus={trip.windStatus}
          onDaysChange={trip.setDays}
          onMinHoursChange={trip.setMinHours}
          onMaxHoursChange={trip.setMaxHours}
          onSpeedChange={trip.setSpeedKnots}
          onRoundTripChange={trip.setRoundTrip}
          onStartDateChange={trip.setStartDate}
          onDepartureChange={trip.setDepartureMinutes}
          onMastHeightChange={trip.setMastHeightFeet}
          onWindAwareChange={trip.setWindAware}
        />

        <div className={stack({ gap: "3" })}>
          <LocationPicker
            label="Start"
            locations={selectableStops}
            value={trip.startSlug}
            onChange={trip.setStartSlug}
          />
          <LocationPicker
            label={trip.days > 1 ? "Day 1 destination" : "Destination"}
            locations={selectableStops}
            value={trip.firstDestinationSlug}
            onChange={trip.setFirstDestinationSlug}
          />

          {trip.days > 1 && !trip.roundTrip ? (
            <LocationPicker
              label="End at (optional)"
              locations={selectableStops}
              value={trip.endSlug}
              onChange={trip.setCustomEndSlug}
            />
          ) : null}

          {hasStartAndFirstStop && trip.tripDays[0]?.route === null ? (
            <p className={css({ fontSize: "bodySm", lineHeight: "bodySm", color: "ink.muted" })}>
              No known route between these locations yet.
            </p>
          ) : null}
        </div>
        </div>

        <DayItinerary
          tripDays={trip.tripDays}
          locations={selectableStops}
          locationsBySlug={locationsBySlug}
          dayConditions={trip.dayConditions}
          minNm={trip.minNm}
          maxNm={trip.maxNm}
          speedKnots={trip.speedKnots}
          onPin={trip.setDayDestination}
          onClearPin={trip.clearDayDestination}
          onCycle={trip.cycleDayDestination}
          isPinned={trip.isPinned}
        />

        {hasRoutes ? (
          <RouteSummaryPanel
            tripDays={trip.tripDays}
            totalNm={trip.totalNm}
            speedKnots={trip.speedKnots}
            departureMinutes={trip.departureMinutes}
            mastHeightFeet={trip.mastHeightFeet}
            locationsBySlug={locationsBySlug}
            dayConditions={trip.dayConditions}
            currentsLoading={trip.currentsStatus === "loading"}
            obstructionsFor={composition.obstructionsFor}
          />
        ) : null}

        {sharedTripState !== null ? <ShareRouteControls state={sharedTripState} /> : null}
        {gpx !== null ? <DownloadGpx exportResult={gpx} /> : null}
        {hasRoutes ? <PrintButton /> : null}
      </aside>

      <div data-print-map className={css({ flex: "1", minHeight: { base: "320px", md: "auto" } })}>
        <MapApp
          locations={selectableStops}
          stopLocations={stopLocations}
          tripDays={trip.tripDays}
          chartPmtilesUrl={chartPmtilesUrl}
        />
      </div>
    </div>
  );
}

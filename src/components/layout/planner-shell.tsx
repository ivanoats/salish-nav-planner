"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState, type MouseEvent } from "react";
import { css } from "styled-system/css";
import { createComposition } from "@/composition-root";
import { LocationPicker } from "@/components/panels/location-picker";
import { RouteSummaryPanel } from "@/components/panels/route-summary-panel";
import { TripResult } from "@/components/panels/trip-result";
import { TripControls } from "@/components/panels/trip-controls";
import { DayItinerary } from "@/components/panels/day-itinerary";
import { MapApp } from "@/components/map/map-app";
import { PrintButton } from "@/components/panels/print-button";
import { DownloadGpx } from "@/components/panels/download-gpx";
import {
  SharedTripWarning,
  ShareRouteControls,
} from "@/components/panels/share-route-controls";
import { rememberPlace, useRecentPlaces } from "@/components/use-device-storage";
import { useTripPlan } from "@/components/use-trip-plan";
import {
  sharedTripStateFromPlan,
  useShareableTripUrl,
} from "@/components/use-shareable-trip-url";
import { decodeSharedTrip } from "@/application/shareable-trip-url";
import { buildGpxExport } from "@/application/gpx-export";
import { isTripStop, type Location, type Waypoint } from "@/domain/location";
import {
  buildLaneNetwork,
  buildMeshGraph,
  type LaneNetwork,
  type MeshFeatureCollection,
  type MeshGraph,
  type TrafficLanes,
} from "@ivanoats/water-routing";
import type { Obstruction } from "@/domain/obstruction";
import type { TidalPass } from "@/domain/pass";
import type { RouteEdge } from "@/domain/route";
import type { WindZone } from "@/domain/wind-zone";

const fetchData = async <T,>(name: string, signal: AbortSignal): Promise<T> => {
  const response = await fetch(`/data/${name}`, { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
};

interface PlannerShellProps {
  readonly locations: readonly Location[];
  readonly edges: readonly RouteEdge[];
  readonly waypoints: readonly Waypoint[];
  readonly passes: readonly TidalPass[];
  readonly windZones: readonly WindZone[];
  readonly obstructions: readonly Obstruction[];
  readonly chartPmtilesUrl?: string;
  readonly gpxExportEnabled: boolean;
}

/** Pick a place and offer it first next time. */
const remembering = <T extends string | null>(pick: (slug: T) => void) => (slug: T) => {
  if (slug !== null) rememberPlace(slug);
  pick(slug);
};

/** Jump without a hash entry, which would let Back restore an older trip URL. */
const showItinerary = (event: MouseEvent) => {
  const heading = document.getElementById("itinerary");
  if (heading === null) return;
  event.preventDefault();
  heading.focus({ preventScroll: true });
  heading.scrollIntoView();
};

export function PlannerShell({
  locations,
  edges,
  waypoints,
  passes,
  windZones,
  obstructions,
  chartPmtilesUrl,
  gpxExportEnabled,
}: PlannerShellProps) {
  const composition = useMemo(
    () => createComposition({ locations, edges, waypoints, passes, windZones, obstructions }),
    [locations, edges, waypoints, passes, windZones, obstructions]
  );

  // Read the trip from the live URL, once per mount. The page's server
  // payload is cached without the trip when the URL is updated in place,
  // so Back from About would otherwise restore an empty planner.
  const searchParams = useSearchParams();
  const [sharedTrip] = useState(() =>
    decodeSharedTrip(
      searchParams,
      new Set(locations.map((location) => location.slug).filter(isTripStop))
    )
  );

  const [mesh, setMesh] = useState<MeshGraph | null>(null);
  const [meshFailed, setMeshFailed] = useState(false);
  const [laneNetwork, setLaneNetwork] = useState<LaneNetwork | null>(null);
  const [lanesFailed, setLanesFailed] = useState(false);
  const trip = useTripPlan(composition, sharedTrip.state, mesh, laneNetwork);
  const recentPlaces = useRecentPlaces();
  const pickStart = useMemo(() => remembering(trip.setStartSlug), [trip.setStartSlug]);
  const pickDestination = useMemo(
    () => remembering(trip.setFirstDestinationSlug),
    [trip.setFirstDestinationSlug]
  );
  const sharedTripState = sharedTripStateFromPlan(trip);
  useShareableTripUrl(sharedTripState, sharedTrip.hasSharedTrip);

  const hasRoutes = trip.tripDays.some((day) => day.route !== null);
  useEffect(() => {
    let cancelLoad: (() => void) | undefined;
    if (hasRoutes && mesh === null) {
      const controller = new AbortController();

      const load = async () => {
        setMeshFailed(false);
        const collection = await fetchData<MeshFeatureCollection>("salish-mesh.json", controller.signal);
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

  // The lanes extend the mesh, so they wait for it. Most trips never ask.
  const wantsLanes = trip.squareLanes && mesh !== null && laneNetwork === null;
  useEffect(() => {
    if (!wantsLanes || mesh === null) return undefined;
    const controller = new AbortController();
    const load = async () => {
      setLanesFailed(false);
      const lanes = await fetchData<TrafficLanes>("traffic-lanes.json", controller.signal);
      if (!controller.signal.aborted) setLaneNetwork(buildLaneNetwork(mesh, lanes));
    };
    load().catch((error: unknown) => {
      if (!controller.signal.aborted) {
        setLanesFailed(true);
        console.warn("[planner] Traffic lanes unavailable.", error);
      }
    });
    return () => controller.abort();
  }, [wantsLanes, mesh]);
  const lanesLoading = wantsLanes && !lanesFailed;

  const settledStatus = wantsLanes ? "error" : "idle";
  const lanesStatus = lanesLoading ? "loading" : settledStatus;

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
    const ready = mesh !== null && !lanesLoading;
    const waiting = meshFailed ? "unavailable" : "loading";
    const geometry = ready ? "ready" : waiting;
    return buildGpxExport(trip.tripDays, locationsBySlug, geometry);
  }, [gpxExportEnabled, trip.tripDays, locationsBySlug, mesh, meshFailed, lanesLoading]);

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
    <div className="planner">
      <aside aria-label="Trip planner controls" data-print-sidebar className="trip-panel">
        <SharedTripWarning issues={sharedTrip.issues} />

        <section data-print-hide className="trip-stops">
          <div className="section-title">
            <h2>Your route</h2>
            {hasRoutes && <a href="#itinerary" onClick={showItinerary}>View itinerary</a>}
          </div>
          <div className="trip-ends">
            <LocationPicker
              label="Start"
              locations={selectableStops}
              value={trip.startSlug}
              onChange={pickStart}
              recent={recentPlaces}
            />
            <LocationPicker
              label={trip.days > 1 ? "Day 1 destination" : "Destination"}
              locations={selectableStops}
              value={trip.firstDestinationSlug}
              onChange={pickDestination}
              recent={recentPlaces}
            />
            {/* On longer trips the first stop is not the far end to come back from. */}
            {trip.days === 1 ? (
              <button
                type="button"
                className="swap-ends"
                aria-label="Swap start and destination"
                title="Swap start and destination"
                disabled={trip.startSlug === null && trip.firstDestinationSlug === null}
                onClick={trip.swapEnds}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M8 20V4M4 8l4-4 4 4M16 4v16M12 16l4 4 4-4" />
                </svg>
              </button>
            ) : null}
          </div>

          {trip.days > 1 && !trip.roundTrip ? (
            <LocationPicker
              label="End at (optional)"
              locations={selectableStops}
              value={trip.endSlug}
              onChange={remembering(trip.setCustomEndSlug)}
              recent={recentPlaces}
            />
          ) : null}

          {hasStartAndFirstStop && trip.tripDays[0]?.route === null ? (
            <p className={css({ fontSize: "bodySm", lineHeight: "bodySm", color: "ink.muted" })}>
              No known route between these locations yet.
            </p>
          ) : null}
          <TripResult
            tripDays={trip.tripDays}
            totalNm={trip.totalNm}
            speedKnots={trip.speedKnots}
            departureMinutes={trip.departureMinutes}
            mastHeightFeet={trip.mastHeightFeet}
            dayConditions={trip.dayConditions}
            checking={
              (mesh === null && !meshFailed) || lanesLoading || trip.currentsStatus === "loading"
            }
            obstructionsFor={composition.obstructionsFor}
          />
        </section>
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
            squareLanes={trip.squareLanes}
            lanesStatus={lanesStatus}
            onDaysChange={trip.setDays}
            onMinHoursChange={trip.setMinHours}
            onMaxHoursChange={trip.setMaxHours}
            onSpeedChange={trip.setSpeedKnots}
            onRoundTripChange={trip.setRoundTrip}
            onStartDateChange={trip.setStartDate}
            onDepartureChange={trip.setDepartureMinutes}
            onMastHeightChange={trip.setMastHeightFeet}
            draftFeet={trip.draftFeet}
            onDraftChange={trip.setDraftFeet}
            onWindAwareChange={trip.setWindAware}
            onSquareLanesChange={trip.setSquareLanes}
          />
        </div>

        {hasRoutes && <h2 id="itinerary" tabIndex={-1}>Itinerary</h2>}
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
            draftFeet={trip.draftFeet}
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

      <section data-print-map className="map-region" aria-label="Trip map">
        <MapApp
          onStart={pickStart}
          onDestination={pickDestination}
          locations={selectableStops}
          stopLocations={stopLocations}
          tripDays={trip.tripDays}
          chartPmtilesUrl={chartPmtilesUrl}
        />
      </section>
    </div>
  );
}

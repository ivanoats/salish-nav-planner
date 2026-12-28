import type { Metadata } from "next";
import { locationSymbols } from "@/components/map/location-symbols";

export const metadata: Metadata = {
  title: "About | Salish Sea Nav Planner",
  description: "How to plan a Salish Sea cruise, read the map, and check the sources behind each leg.",
};

export default function About() {
  return (
    <article className="guide">
      <h1>About the planner</h1>
      <p className="intro">
        How far can you get before dinner? Plan one to seven days on Puget Sound
        and the Salish Sea around the hours you want to spend underway.
      </p>
      <section>
        <h2>Plan a trip</h2>
        <p>
          Choose a start and your first destination. Set the number of days,
          departure time and cruising speed. For longer trips, the planner
          suggests overnight stops within your daily range. Use Next to try
          another stop or pin one you want to keep.
        </p>
        <p>
          Change your speed or hours to see which stops come within reach.
          Once the itinerary is complete, use Copy link to share it.
        </p>
      </section>
      <section>
        <h2>Read the map</h2>
        <dl className="map-key">
          <dt><span className="symbol group" aria-hidden="true">#</span>Group</dt>
          <dd>Select a number to zoom in on nearby locations.</dd>
          <dt><span className="symbol anchor" aria-hidden="true"><svg viewBox="0 0 24 24"><path d={locationSymbols.anchor} /></svg></span>Anchor</dt>
          <dd>The name includes “Marina” or “Anchorage”. Check access and availability separately.</dd>
          <dt><span className="symbol pin" aria-hidden="true"><svg viewBox="0 0 24 24"><path d={locationSymbols.pin} /></svg></span>Pin</dt>
          <dd>Other planning stops, including offshore approaches.</dd>
        </dl>
        <p>
          A dashed line marks an approximate track that may cross land.
          Even a solid line can miss shoals, obstructions or traffic lanes.
          Check each leg against current nautical charts before you leave.
        </p>
      </section>
      <section id="sources">
        <h2>Data sources</h2>
        <p>
          Distances and passage names come from <a href="https://www.nwcruising.net/">nwcruising.net</a>.
          The map opens on <a href="https://openwaters.io/charts/seamap/">Open Waters Seamap</a>.
          Its approximate depths and seamarks do not affect the route.
          If Seamap can’t load, the planner switches to <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>.
          You can also switch maps in the Basemap menu.
        </p>
        <p>
          <a href="https://open-meteo.com/">Open-Meteo</a> supplies regional wind forecasts.
          Current predictions for tidal passes come from <a href="https://tidesandcurrents.noaa.gov/">NOAA</a> in
          the United States and the <a href="https://www.tides.gc.ca/en">Canadian Hydrographic Service</a> in Canada.
          The planner estimates arrival times from your departure and cruising speed.
        </p>
      </section>
    </article>
  );
}

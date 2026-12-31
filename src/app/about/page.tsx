import type { Metadata } from "next";
import { locationSymbols } from "@/components/map/location-symbols";
import { Hero } from "./hero";

export const metadata: Metadata = {
  title: "About | Salish Sea Nav Planner",
  description: "How to plan a Salish Sea cruise, read the map, and check the sources behind each leg.",
};

export default function About() {
  return (
    <article>
      <Hero />
      <div className="guide">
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
        <section id="map-key">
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
          <p>
            In US waters the planner compares your draft, plus 2 ft under the keel, with the depths on
            NOAA charts at low tide. It looks for a deeper way and tells you where a leg may be too
            shallow. It does not add the tide, and it does not check draft in Canadian waters.
          </p>
          <p>
            You can ask for tracks that cross shipping lanes at right angles. This covers the traffic
            separation schemes on NOAA charts, south of 49.08° N. It leaves out two-way routes such as
            Rosario and Haro Straits, and does not account for traffic or current.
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
            Most of the drawn routes are traced from the <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> shoreline,
            © OpenStreetMap contributors, available under
            the <a href="https://opendatacommons.org/licenses/odbl/1-0/">Open Database License</a>.
          </p>
          <p>
            <a href="https://open-meteo.com/">Open-Meteo</a> supplies regional wind forecasts.
            Current predictions for tidal passes come from <a href="https://tidesandcurrents.noaa.gov/">NOAA</a> in
            the United States and the <a href="https://www.tides.gc.ca/en">Canadian Hydrographic Service</a> in Canada.
            The planner estimates arrival times from your departure and cruising speed.
          </p>
          <p>
            In Canadian waters, many of the drawn routes steer around shallow areas found in{" "}
            <a href="https://open.canada.ca/data/en/dataset/d3881c4c-650d-4070-bf9b-1e00aabf0a1d">CHS NONNA bathymetric data</a>.
            Those depths are coarse, have gaps and are not for navigation. Routes still cross
            shoals, mostly near harbours and in narrow passes.
          </p>
        </section>
        <section id="chs-notice">
          <h2>Canadian Hydrographic Service notice</h2>
          <p>
            This product was made by Ivan Storck and contains intellectual property of the Canadian
            Hydrographic Service (CHS) of the Department of Fisheries and Oceans.
          </p>
          <p>
            This product does not meet the requirements of the Navigation Safety Regulations, 2020 under
            the Canada Shipping Act, 2001. Charts and publications issued by or on the authority of CHS
            must be used to meet the requirements of those regulations.
          </p>
          <p>
            The copyright in the data are and remain the property of His Majesty the King in Right of
            Canada and shall not be sold, licensed, leased, assigned or given to a third party.
          </p>
          <p>
            The incorporation of CHS data in this product does not constitute an endorsement or an
            approval of this product by the Canadian Hydrographic Service, the Department of Fisheries and
            Oceans or His Majesty the King in Right of Canada.
          </p>
          <p>
            Contains information licensed under
            the <a href="https://open.canada.ca/en/open-government-licence-canada">Open Government Licence – Canada</a>.
          </p>
        </section>
      </div>
    </article>
  );
}

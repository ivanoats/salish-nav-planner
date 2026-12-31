# @ivanoats/salish-water-data

A network of navigable water for the Salish Sea and the BC Inside Passage, with
bridges, tidal passes and shipping lanes. It is the data behind
[Salish Nav Planner](https://github.com/ivanoats/salish-nav-planner).

It is for planning, not for navigation. The lines clear no rocks and may cross
shoals. Navigate from current charts.

This package is not on npm. Its `private` flag stops `npm publish` until it is
settled that the lines and penalties derived from Canadian depths may be
published there. See the notice from the Canadian Hydrographic Service below.

```js
import { network, spans } from "@ivanoats/salish-water-data";
import { buildMeshGraph, findTrack } from "@ivanoats/water-routing";

const water = buildMeshGraph(network);
const result = findTrack(water, {
  from: { lon: -122.6833, lat: 47.9167 }, // Port Ludlow
  to: { lon: -122.75, lat: 48.1167 }, // Port Townsend
  spans,
  airDraftFeet: 63,
  depthFeet: 8, // checked in US waters only
});
```

| Export | File | Contents |
| --- | --- | --- |
| `network` | `network.json` | GeoJSON lines of water, and points for harbours and passes |
| `spans` | `spans.json` | Bridges and cables, with clearance in feet |
| `passes` | `passes.json` | Tidal passes, with their current stations |
| `lanes` | `lanes.json` | Traffic separation schemes in US charts |

The network is about 1.7 MB. In a web page, serve `network.json` and fetch it
instead of importing it.

## License and credits

The database is under the [Open Database License 1.0](LICENSE). If you publish a
changed version, that version has to stay under it.

- **Shoreline:** © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright),
  under the ODbL. The lines are traced from it.
- **US depths, bridges and shipping lanes:** NOAA electronic navigational charts,
  in the public domain.
- **Canadian depths:** they moved some lines and set the `segmentPenalties` in
  Canadian waters. The depths themselves are not included. Contains information
  licensed under the
  [Open Government Licence – Canada](https://open.canada.ca/en/open-government-licence-canada).
- **Harbours:** most names and positions come from
  [nwcruising.net](https://www.nwcruising.net/). Its mileages are not included.

### Canadian Hydrographic Service notice

This product was made by Ivan Storck and contains intellectual property of the
Canadian Hydrographic Service (CHS) of the Department of Fisheries and Oceans.

This product does not meet the requirements of the Navigation Safety
Regulations, 2020 under the Canada Shipping Act, 2001. Charts and publications
issued by or on the authority of CHS must be used to meet the requirements of
those regulations.

The copyright in the data are and remain the property of His Majesty the King in
Right of Canada and shall not be sold, licensed, leased, assigned or given to a
third party.

The incorporation of CHS data in this product does not constitute an endorsement
or an approval of this product by the Canadian Hydrographic Service, the
Department of Fisheries and Oceans or His Majesty the King in Right of Canada.

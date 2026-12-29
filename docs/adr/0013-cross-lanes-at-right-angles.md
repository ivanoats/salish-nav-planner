# 0013. Cross shipping lanes at right angles on request

**Date:** 2026-12-29  
**Status:** Accepted for development

## Context

The navigation mesh follows the middle of open water, which is where the
shipping lanes run. Of 4,104 published route rows, each checked in one
direction with a 50 ft mast, 1,225 have a track that spends more than
0.05 nautical miles in a lane or separation zone at an angle more than 10
degrees from square. Many follow a lane for miles.

Rule 10 of the collision regulations says to avoid crossing traffic lanes as
far as practicable, and otherwise to cross on a heading as nearly as
practicable at right angles to the traffic.

## Decision

Add an unticked checkbox, "Cross shipping lanes at right angles", and keep it
in shared links as `x=1`.

Take the lanes, separation zones and precautionary areas from NOAA's general
charts (US3WA1DF, 1DG, 1ED, 1EE and 1EF). Build three things from them in
`scripts/mesh/traffic-lanes.py`:

- The lanes and zones with their direction of flow.
- Rails: lines 0.1 nautical miles outside the lanes and precautionary areas.
  Loose ends get short feelers so that traced lines nearby can join.
- Crossings every quarter mile, square to the average direction of the lanes
  they cross. All are within 9.5 degrees of square to each lane.

Cut rails and drop crossings where the best-scale NOAA chart shows land, less
than 5 m of water, or a danger within 150 m that is shallower than 5 m or has
no depth.

Join these to the mesh in the browser, not in `salish-mesh.json`. The mesh
file then stays the same, and rebuilding it does not affect the lanes. Any
other mile in a lane costs eleven, so the search uses one only where it has no
choice.

Plan the trip first, then redraw. The option never changes the stops, the
published distances or the bridges. For each leg:

1. Leave a track alone if it is already square or out of the lanes.
2. Otherwise replace only the stretches in the lanes, and keep the rest.
3. Search the whole leg again if that fails, or if it would save more than a
   tenth of the leg's length.
4. If neither gives a square track that passes the usual checks, keep the
   usual track and say so in the itinerary.

A new search alone moved water far from any lane. On the network before
[ADR 0012](0012-us-depths-from-noaa-charts.md), it put 84 rows on traced lines
with more charted land under them, against 16 with this order.

### Checking a replacement

Split each segment at the lane polygon boundaries. Measure every interval
inside a lane once and check its course against every overlapping flow.
Sampling at 0.05 NM intervals used to miss a corner near Blaine after the
network inserted a point on the same line. Check the finished track for
reverse overlaps longer than 0.1 NM in total, including partial segments
at the joins. A 3 m lateral tolerance allows for rounded mesh vertices.
Apply both checks to the local repair and the whole-leg search.

## Consequences

- Of the 1,225 published rows needing a change, 1,181 got a replacement
  and 44 kept the usual track with a warning. These are single-leg checks
  with the December 29 dataset. A trip can use a different sequence of legs.
- Including reverse directions, independent Shapely intersection checks
  on the exported lane polygons found no accepted replacement over the
  0.05 NM limit in 1,472 redrawn cases. The largest oblique distance was
  0.015 NM rounded to three decimals.
- The itinerary says how much longer or shorter the track became, because the
  distance shown is still the published one.
- Precautionary areas have no direction of flow, so a track may cross them on
  any heading.
- Two-way routes, such as those in Rosario and Haro Straits, are left out. So
  is any scheme north of 49.08° N, including First Narrows.
- Heading is not course over ground. A boat steering square to the lane in a
  cross current will not follow the drawn line, and Rule 10 is about heading.

## GPX recheck on 2026-12-29

The regression tests in `cross-lanes.test.ts` pin the GPX coordinates in
both directions. GDAL applied updates to the NOAA ENCs. The check used
the most detailed available coverage, excluding no-coverage polygons,
and intersected whole segments with the chart features. Angles compare
the GPX course to the charted traffic flow. They do not predict heading
in current.

| Route, both directions | GPX (NM) | Lane result | Outside NOAA coverage (NM) |
| --- | ---: | --- | ---: |
| Kingston to Blake Island | 16.83 | Stays outside the lanes | 0 |
| Anacortes to False Creek | 74.39 | Within 0.56° of square in US5WA1KM and US5WA1KN | 25.77 |
| Blaine to Active Pass | 25.32 | Within 0.09° of square in US3WA1EF | 0.67 |

No covered segment intersected charted land. All three routes still
intersect depth areas with a lower bound below 7 ft at chart datum.
These intersections were also on the original tracks with the option off.

- Kingston to Blake Island crosses 18 m of a 1.8 m area at Kingston
  (US5SEAIJ).
- Anacortes to False Creek crosses 80 m of a 0 m area (US3WA1EF).
- Blaine to Active Pass crosses about 1,286 m of 1.8 m areas (US5WA1NN,
  US5WA1NO and US4WA1LI) and two shoreline construction features near
  Blaine (US5WA1NO).

The existing Kingston to Edmonds test also crosses 102 m of 1.8 m areas
with the option on, compared with 18 m off, in both directions (US5SEAIJ).
These depth and approach findings remain open under #53. The lane check
does not establish navigability.

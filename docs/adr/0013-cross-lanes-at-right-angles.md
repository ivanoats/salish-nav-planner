# 0013. Cross shipping lanes at right angles on request

**Date:** 2026-12-29  
**Status:** Accepted for development

## Context

The navigation mesh follows the middle of open water, which is where the
shipping lanes run. Of 4,104 published route rows, each checked in one
direction with a 50 ft mast, 1,215 have a track that spends more than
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
2. Otherwise replace only the stretches in the lanes, and keep the rest. Where
   that means going back to reach a crossing, replace up to 10 nautical miles
   more at each end, but only to save at least half a mile. Then trim any spur
   where the new line turns straight back along the old one.
3. Search the whole leg again if that fails, or if it would save more than a
   tenth of the usual track.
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
reverse overlaps, including partial segments at the joins, and refuse one
with over 0.05 NM more of them than the usual track has. A 3 m lateral
tolerance allows for rounded mesh vertices. Apply both checks to the local
repair and the whole-leg search.

## Consequences

- Of the 1,215 rows, 1,213 now cross squarely. Tacoma to Desolation Sound,
  listed twice, keeps its usual track with a warning. These are single-leg
  checks. A trip can use a different sequence of legs.
- Independent Shapely intersections on the exported lane polygons found at most
  0.015 nautical miles at an angle on any redrawn track. The limit is 0.05.
- None runs back along itself for more than 0.05 nautical miles beyond what its
  usual track does, and none misses a passage that its leg names.
- Half the redrawn tracks grow by less than 0.3 nautical miles, 95% by less
  than 1.7, and none by more than 5.3. Some get shorter, because the rails are
  more direct than the traced lines.
- No rail or crossing passes over water that NOAA charts as land or shallow.
  Thirty-four redrawn rows cross at least 50 m less of it than before. Five
  cross more, on lines already in the mesh east of Victoria, where NOAA's only
  chart is a small-scale one that shows a broad area from 0 m.
- The itinerary says how much longer or shorter the track became, because the
  distance shown is still the published one.
- Precautionary areas have no direction of flow, so a track may cross them on
  any heading.
- Two-way routes, such as those in Rosario and Haro Straits, are left out. So
  is any scheme north of 49.08° N, including First Narrows.
- Heading is not course over ground. A boat steering square to the lane in a
  cross current will not follow the drawn line, and Rule 10 is about heading.

## GPX recheck on 2026-12-29

Since [ADR 0015](0015-straight-lines-across-open-water.md), Anacortes to False
Creek stays outside the lanes and needs no redrawing. Its row below describes
the earlier track.

The regression tests in `cross-lanes.test.ts` pin the GPX coordinates in
both directions. GDAL applied updates to the NOAA ENCs. The check used
the most detailed available coverage, excluding no-coverage polygons,
and intersected whole segments with the chart features. Angles compare
the GPX course to the charted traffic flow. They do not predict heading
in current.

| Route, both directions | GPX (NM) | Lane result | Outside NOAA coverage (NM) |
| --- | ---: | --- | ---: |
| Kingston to Blake Island | 16.79 | Stays outside the lanes | 0 |
| Kingston to Edmonds | 5.19 | Crosses both lanes on one segment in US5SEAIK | 0 |
| Anacortes to False Creek | 74.39 | Within 0.56° of square in US5WA1KM and US5WA1KN | 25.77 |
| Blaine to Active Pass | 25.46 | Within 0.14° of square in US3WA1EF | 0.60 |

No covered segment intersected charted land. Two routes still
intersect depth areas with a lower bound below 7 ft at chart datum.
These intersections were also on the original tracks with the option off.

- Anacortes to False Creek crosses 80 m of a 0 m area (US3WA1EF).
- Blaine to Active Pass crosses about 1,423 m of 1.8 m areas (US5WA1NN,
  US5WA1NO and US4WA1LI) and two shoreline construction features near
  Blaine (US5WA1NO).

The Longbranch mesh rebuild in PR #87 added a point at 47.63529,
-122.47810 to the Kingston to Blake Island track. I rechecked both
directions against the December 29 NOAA cells before updating the GPX
digest. The 80-point track stayed outside the lanes with no land
crossings. The only depth finding was the same 18 m at Kingston.

Both Kingston trips now use the
[offshore approach](../gpx-route-verification.md#kingston-offshore-approach).
The 18 m intersection is gone in both directions with the option on
or off. The other depth and approach findings remain open under #53.
The lane check does not establish navigability.

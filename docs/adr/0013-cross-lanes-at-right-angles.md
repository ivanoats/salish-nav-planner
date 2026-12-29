# 0013. Cross shipping lanes at right angles on request

**Date:** 2026-12-29  
**Status:** Accepted for development

## Context

The navigation mesh follows the middle of open water, which is where the
shipping lanes run. Of 4,104 published route rows, each checked in one
direction with a 50 ft mast, 1,217 have a track that spends more than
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

## Consequences

- All 1,217 rows now cross squarely. A track may still spend up to 0.05
  nautical miles at an angle, measured against the exact lane edges.
- None runs back along itself for more than 0.05 nautical miles beyond what its
  usual track does, and none misses a passage that its leg names.
- Half the redrawn tracks grow by less than 0.3 nautical miles, 95% by less
  than 1.7, and none by more than 5.3. Some get shorter, because the rails are
  more direct than the traced lines.
- No rail or crossing passes over water that NOAA charts as land or shallow.
  Thirty-six redrawn rows cross at least 50 m less of it than before. Five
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

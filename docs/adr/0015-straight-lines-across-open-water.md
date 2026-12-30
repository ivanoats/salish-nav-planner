# 0015. Cut straight across open water

**Date:** 2026-12-30
**Status:** Accepted for development

## Context

The network follows named channels and the published harbour pairs. A trip
between two of those lines went a long way round water that is deep and wide.
Port Townsend to Friday Harbor was drawn at 40.0 NM. nwcruising.net publishes
30.2.

## Decision

Add straight lines across open water to the network as a last build step.

- **Where.** Every cell of about 100 m that a line crosses, and the cells
  beside it, must be deep and clear. On NOAA's charts that means 9.1 m or more,
  the 30 ft contour, with no rock, wreck, structure or area closed to entry.
  The Canadian NONNA grids do not show rocks, so the limit there is 20 m, and
  NOAA's chart wins where it covers the same water. A cell with no data counts
  as closed.
- **Which.** Lines join points of the network, the ends of the charted lane
  crossings, and a 2 NM grid in wide water. A line is added only where the
  network is over 4% longer than going straight, starting with the shortest.
- **Lanes.** No line runs along a shipping lane. One may cross a lane squarely.
- **When.** The lines are marked `shortcut`. A track uses them only to save
  at least half a mile and 3% of its length, or when nothing else fits. The
  traced lines keep to named channels and many were checked against charts.

Trips between US harbours have a network of their own, so they get lines of
their own too.

The minimum depths are parameters of `open-water-depths.py`, and each line
records the smaller one as `minDepthMetres`.

## Consequences

Figures are for all 4,982 published legs, both ways, with a 50 ft mast.

- 1,456 legs are shorter by over 1 NM and 696 by over 5 NM. None is longer by
  over 0.2 NM. Port Townsend to Friday Harbor is now 32.5 NM.
- Legs over 10% and 1 NM longer than published fall from 1,344 to 714.
- Dashed legs fall from 192 to 144, and no leg loses its water route.
- Miles that slant through shipping lanes fall from 10,697 to 6,103. On 78
  legs they rise.
- The new lines cross no charted US shallows and no coastline.
- Legs with over 200 m in charted US shallows fall from 554 to 526. Sixteen
  legs have 56 m more, because they now use the Port Townsend Canal.
- A first build selected a spur that crossed 29.7 m of land on NOAA
  US5WA1HN (edition 1, update 0). The corrected spur turns north only after
  clearing the breakwater. The full 34.09 NM Port Townsend to Blakely
  Island Marina leg via Thatcher Pass cleared land, structures and drying
  areas in both directions in the 2026-12-30 ENC check. About 187 m remains
  in a depth band that cannot confirm 8 ft of water. The 32.48 NM Friday
  Harbor leg from Port Townsend also cleared those checks both ways.
  The check used the most detailed NOAA coverage at each point, with
  updates applied. It does not establish navigational clearance.
- Quarter samples with 30, 60 and 140 ft masts lost no water route and
  went under no fixed bridge that is too low.
- With right-angle lane crossings on, 950 of 956 sampled legs that need
  redrawing can be, against 1,206 of 1,210 before. Neah Bay to Sequim is newly
  among those that keep their usual track with a warning.
- Port Ludlow to Sequim goes outside Marrowstone Island with any mast. That
  is 1.2 NM shorter than the canal.
- Victoria to Friday Harbor stays at 29.3 NM. The lines would save 0.6 NM,
  which is under 3%.
- The mesh file grows from 167 to 237 KB compressed. Finding a track takes about
  32 ms instead of 14 ms.

Straight lines ignore traffic, current, and wind. Check a route on current
charts.

## Rebuilding

`npm run mesh` ends with this step, and `npm run mesh:open-water` repeats it
alone. The NOAA list is committed as `scripts/mesh/us-open-water.json`. The
Canadian one is NONNA data and stays out of Git. See
[ADR 0010](0010-canadian-depth-screen.md#building-with-the-depths) and
[ADR 0012](0012-us-depths-from-noaa-charts.md#updating-the-list).

# Canadian route review

Screen of the Canadian part of `public/data/salish-mesh.json`, run on
2026-12-28. The first run found 87 Canadian lines drawn across land. **None
crosses more than 50 m of land now.** Lines now also steer
around shallow water where they can. None of this is a chart review.

## Land crossings

[land-crossings.py](../scripts/mesh/land-crossings.py) compares the mesh with
the water polygons in OpenStreetMap vector tiles ([OpenFreeMap][ofm] build
2026-12-20, zoom 14). It is independent of the raster that traced the lines.

| Whole mesh | Before | After the land fixes |
| --- | ---: | ---: |
| Lines crossing more than 50 m of land | 202 of 1,399 | 26 of 1,394 |
| Published legs more than 25% too long | 291 | 216 |
| Published legs more than 50% too long | 68 | 30 |
| Connected components | 1 | 1 |
| Published legs with no water route | 0 | 0 |

The figures in this section are from before the depth routing below. The line
total changed because nine links between neighbouring corridors went
and four came. All corridors, spurs and published legs are still there.

### What was wrong

- **Islands were filled in as water.** The build opens bays that the ocean
  flood cannot enter, starting from points 200 m to seaward of the coastline.
  Beside a narrow inlet, such a point can land on the island opposite. The
  coastline around each basin now votes, and a basin opens only when more of
  it says sea than land. This rejected 617 basins, and it fixed Pirates Cove,
  Trincomali Channel, Plumper Sound and Matia to Bedwell Harbour.
- **Narrow entrances were cut straight through their banks.** Any stretch
  that crosses the shoreline is now traced again on a 10 m grid of the same
  coastline. Dodd Narrows, Von Donop, Squirrel Cove and Grace Harbour also
  needed a named patch to open the right entrance on the 80 m raster.
- **Some control points were ashore.** They only worked because the islands
  counted as water. Those in Plumper Sound, Navy Channel, Active Pass,
  Pylades Channel, Johnstone Strait, Tribune Channel and Bellingham Channel
  have moved to mid-channel.

### What remains

All 18 lines are in US waters. They follow the Duwamish Waterway, the Ship
Canal or the lakes behind it. These are real channels that lie behind the
coastline, and the tiles may not draw them as water at this zoom. One of them,
`link-elliott-bay-lake-washington`, crosses more than before (7.3 km, was
4.6 km) because it now starts further up the Duwamish.

Eight more lines ended about 680 m ashore at Wollochet Bay until its position
was corrected ([ADR 0011](adr/0011-search-for-leg-tracks.md)).

Some legs still take a long way round. Octopus Islands to Big Bay is 30.7 NM
against 9.4 published, Eden Island to Waddington Bay is 13.0 against 4.6, and
Sullivan Bay to Port Hardy is 68.6 against 29.1. They stay in the water.

[ofm]: https://openfreemap.org/

## Shallow water

[nonna-review.py](../scripts/mesh/nonna-review.py) compared the mesh with
eight CHS NONNA-100 tiles at the 2.1336 m threshold. The build now steers
around cells below that threshold where there is a deeper way
([ADR 0010](adr/0010-canadian-depth-screen.md)).

| Result | Land fixes only | Steering around shoals |
| --- | ---: | ---: |
| Lines crossing at least one shallow cell | 400 | 370 |
| No shallow cell found, but with data gaps | 182 | 196 |
| No shallow cell found, data throughout | 72 | 92 |
| Outside the tiles, not checked | 740 | 739 |
| Distance over shallow cells, all lines | 200 km | 93 km |
| Of that, within 1 km of a harbour | 104 km | 72 km |
| Of that, within 2 km of a tidal pass | 3 km | 2 km |
| Of that, elsewhere | 94 km | 19 km |

Water shared by several lines counts once for each. The line count barely
moves because most lines end in a shallow harbour. The distance away from
harbours and passes is the better measure, and it fell by more than three
quarters. Land crossings are the same 26 lines.

### What moved

- The Steveston legs now stay outside Roberts Bank and Sturgeon Bank.
- The Comox legs to Hornby Island, Savary Island, Lund and Tribune Bay, and
  the Savary Island legs, go round the shoals between them.
- Sidney Channel passes clear of the shoals off Sidney Island and reaches
  Sidney from the north.
- Legs from Cortes Island to Savary Island and Lund go round the shoals south
  of Cortes Island.
- The Strait of Georgia corridor no longer crosses a shallow cell.

The distance-only mesh diagnostic counts 222 published legs more than 25%
longer than their published distances, against 216 before. The app also
applies depth costs and checks named passages, so its track can differ.

### Resolved tracks on PR #82

The following checks used the planner's final coordinates in both directions
with a 50 ft mast. The regression tests in
[depth-routing.test.ts](../src/application/__tests__/depth-routing.test.ts)
pin the checked geometry and compare it with the GPX export. Distances below
measure the polyline. The itinerary still uses published distances.

| Endpoints | Track (NM) | Depth screen |
| --- | ---: | --- |
| French Creek and Malibu Rapids via Pender Harbour | 64.26 | NONNA, 14.37 NM unknown |
| Tsehum Harbour and Victoria | 24.81 | NONNA, full sampled coverage |
| Friday Harbor and Port Angeles | 36.78 | NOAA ENC depth areas |
| Friday Harbor and Sekiu | 66.74 | NOAA ENC depth areas |

The last three changed with the [open water lines][open-water] and were
checked again on 2026-12-30 against NONNA and the NOAA ENCs. The OpenFreeMap
check below was of the earlier tracks.

[open-water]: gpx-route-verification.md#tracks-changed-by-open-water-lines

OpenFreeMap found no land intersection on the eight tracks at a zero-metre
threshold. Intersecting each segment with the NONNA shallow grid found no
marked cell. The US tracks were also checked against NOAA ENCs, using the
most detailed available coverage first. No land, shoreline structure or
depth area below 2.1336 m intersected them. Depth and dredged areas with
a lower bound of at least 2.1336 m covered both US tracks. These checks
do not address isolated hazards, tides or required under-keel clearance.

The previous French Creek track missed the 1 NM Pender Harbour check,
triggering a three-point fallback across 55.8 km of mapped land. The new
line uses the outer approach to Pender Harbour. It starts offshore at
French Creek and ends southwest of Malibu Rapids. Sekiu also ends offshore,
before the shallow area in NOAA US4WA1ID. These endpoints apply to every
trip using those stops and do not provide directions into the harbours.

The Tsehum Harbour track previously cut through the Sidney approach,
including 31.9 m of drying cells. Applying the depth cost when joining
segments removes that shortcut. Both Friday Harbor tracks avoid a shortcut
through Oak Bay. All 1,510 US-only single-leg tracks in the local comparison
matched a separate build with depths disabled.

### What is still shallow

- **Harbours and passes.** Dodd Narrows, Telegraph Harbour, Bedwell Harbour,
  Silva Bay and Pirates Cove have the most. The cells are about 111 m, so in
  a narrow channel a cell is often mostly bank. The grid cannot place a line
  there, and NONNA-10 tiles might.
- **No deeper way in this grid.** The approach to Gorge Harbour is the longest
  stretch, followed by Ladysmith Harbour and the last part of the Steveston
  approach, which may be a dredged channel that the grid blurs.

Check all of these against a current chart. A line without a finding is
still unreviewed, and gaps in the data count as unknown, not deep.

The grids and per-location depths are not published here. See the data terms
in [ADR 0010](adr/0010-canadian-depth-screen.md#data-terms).

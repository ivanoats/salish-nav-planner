# Canadian route review

Screen of the Canadian part of `public/data/salish-mesh.json`, run on
2026-12-28. The first run found 87 Canadian lines drawn across land. **None
crosses more than 50 m of land now.** The shallow-water results have not
improved, and none of this is a chart review.

## Land crossings

[land-crossings.py](../scripts/mesh/land-crossings.py) compares the mesh with
the water polygons in OpenStreetMap vector tiles ([OpenFreeMap][ofm] build
2026-12-20, zoom 14). It is independent of the raster that traced the lines.

| Whole mesh | Before | After |
| --- | ---: | ---: |
| Lines crossing more than 50 m of land | 202 of 1,399 | 26 of 1,394 |
| Published legs more than 25% too long | 291 | 216 |
| Published legs more than 50% too long | 68 | 30 |
| Connected components | 1 | 1 |
| Published legs with no water route | 0 | 0 |

The line total changed because nine links between neighbouring corridors went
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

All 26 lines are in US waters:

- Eighteen follow the Duwamish Waterway, the Ship Canal or the lakes behind
  it. These are real channels that lie behind the coastline, and the tiles
  may not draw them as water at this zoom. One of them,
  `link-elliott-bay-lake-washington`, crosses more than before (7.3 km, was
  4.6 km) because it now starts further up the Duwamish.
- Eight end at Wollochet Bay, whose published position is about 680 m ashore.
  That position is already a reading of a misprint, so it needs a better
  source before it moves.

Some legs still take a long way round. Octopus Islands to Big Bay is 30.7 NM
against 9.4 published, Eden Island to Waddington Bay is 13.0 against 4.6, and
Sullivan Bay to Port Hardy is 68.6 against 29.1. They stay in the water.

[ofm]: https://openfreemap.org/

## Shallow water

[nonna-review.py](../scripts/mesh/nonna-review.py) compared the mesh with
eight CHS NONNA-100 tiles at the 2.1336 m threshold.

| Result | Before | After |
| --- | ---: | ---: |
| Cross at least one cell below the threshold | 401 | 400 |
| No shallow cell found, but with data gaps | 182 | 182 |
| No shallow cell found, data throughout | 73 | 72 |
| Outside the tiles, not checked | 743 | 740 |

The land fixes were not meant to change this. The total distance over shallow
cells, counting shared water once per line, rose from 187 to 200 km. Most of
the increase is on lines that used to cut across land and now follow the real
inlet, and most of the rest is on legs that now go through Dodd Narrows.

No NONNA depth has been used to move a line. Doing that would make the mesh a
product derived from the grids, so the licence question in ADR 0010 comes
first.

Do not read 400 as the number of bad routes. The cells are about 111 m, so
in a narrow pass or beside a harbour the cell often includes the bank. Edges
also share water, so one shoal can count many times. NONNA-10 tiles would
separate the banks from the channels.

Long shallow stretches away from the harbours are the ones to check against
a chart first: the Steveston legs over the banks off the Fraser, the
approaches to Comox, the legs west of Savary Island, and Sidney Channel.

The grids and per-location depths are not published here. See the data terms
in [ADR 0010](adr/0010-canadian-depth-screen.md#data-terms).

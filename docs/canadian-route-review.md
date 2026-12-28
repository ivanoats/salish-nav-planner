# Canadian route review

First screen of the Canadian part of `public/data/salish-mesh.json`, run on
2026-12-28. **It found lines drawn across land.** Nothing has been corrected
yet, and none of this is a chart review.

## Land crossings

[land-crossings.py](../scripts/mesh/land-crossings.py) compares the mesh with
the water polygons in OpenStreetMap vector tiles ([OpenFreeMap][ofm] build
2026-12-20, zoom 14). The build has its own land check, but that check uses
the raster that traced the lines, so it cannot see errors in the raster.

Of the 670 lines with a Canadian harbour, or corridors lying north of 48.3° N,
87 cross more than 50 m of land. They share a small number of places:

| Place | Land crossed | Near | Lines |
| --- | ---: | --- | --- |
| Pirates Cove approach | 2,080 m | 49.0994, -123.7403 | The spur and 8 edges |
| Trincomali Channel and Plumper Sound corridors | 1,370 m and 870 m | 48.8220, -123.2360 | Both corridors |
| Matia to Bedwell Harbour | 1,120 m | 48.7466, -122.8345 | 1 edge |
| Grace Harbour approach | 860 m | 50.0533, -124.7376 | The spur and 3 edges |
| Von Donop entrance | 790 m | 50.1362, -124.9336 | The spur and 1 edge |
| Squirrel Cove entrance | 580 m | 50.1363, -124.9163 | The spur and 4 edges |
| Gorge Harbour entrance | 530 m | 50.0975, -125.0308 | The spur and 8 edges |
| Waddington Bay | 450 m | 50.7195, -126.6197 | The spur and 3 edges |
| Echo Bay | 330 m | 50.7502, -126.4981 | The spur and 14 edges |
| Dodd Narrows stop | 290 m | 49.1360, -123.8152 | The spur and 11 edges |
| Malibu Rapids | 210 to 250 m | 50.1702, -123.8414 | The corridor and 2 edges |

Matilpi (119 m), French Creek to Secret Cove (72 m), Octopus Islands (61 m)
and Secret Cove (54 m) are smaller. The README already describes the Gorge
Harbour, Squirrel Cove and Von Donop entrances as drawn, not traced. The
Pirates Cove crossing and the two corridors are not covered by that caveat.

Across the whole mesh the figure is 202 of 1,399 lines, so US lines are
affected too. Some of those, such as the Duwamish Waterway and the Ship Canal,
follow real channels that the tiles may not draw as water at this zoom.

[ofm]: https://openfreemap.org/

## Shallow water

[nonna-review.py](../scripts/mesh/nonna-review.py) compared the mesh with
eight CHS NONNA-100 tiles at the 2.1336 m threshold.

| Result | Lines |
| --- | ---: |
| Cross at least one cell below the threshold | 401 |
| No shallow cell found, but with data gaps | 182 |
| No shallow cell found, data throughout | 73 |
| Outside the tiles, not checked | 743 |

Do not read 401 as the number of bad routes. The cells are about 111 m, so
in a narrow pass or beside a harbour the cell often includes the bank. Edges
also share water, so one shoal can count many times. NONNA-10 tiles would
separate the banks from the channels.

Long shallow stretches away from the harbours are the ones to check against
a chart first: the Steveston legs over the banks off the Fraser, the
approaches to Comox, the legs west of Savary Island, and Sidney Channel.

The grids and per-location depths are not published here. See the data terms
in [ADR 0010](adr/0010-canadian-depth-screen.md#data-terms).

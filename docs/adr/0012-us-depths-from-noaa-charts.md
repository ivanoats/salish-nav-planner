# 0012. Route US legs round water NOAA charts as shallow

**Date:** 2026-12-29
**Status:** Accepted for development

## Context

[ADR 0010](0010-canadian-depth-screen.md) gave the build depths for Canadian
waters only. A check of the 840 lines in US waters against NOAA's vector
charts found 282 that cross water charted under 1.8 m. Two had been noticed on
the map: the Skagit Bay line ran over the flats east of the red buoys, and
Anacortes to Matia Island crossed the Padilla Bay mudflats.

## Decision

List the shallow cells with [enc-shoals.py](../../scripts/mesh/enc-shoals.py)
and give them the same cost as the Canadian ones: a line goes round where
there is a deeper way, and crosses where there is none.

- The limit is 1.8 m, the 6 ft contour. NOAA draws no contour at the 7 ft that
  ADR 0010 uses.
- The largest-scale chart wins where charts overlap.
- Cells are 0.0002 degrees, about 15 by 22 m. Coarser ones closed marked
  channels between banks.
- Rocks, wrecks and obstructions mark the cells around them, so lines pass
  about 40 m clear where there is room.
- The 80 m search uses a coarser copy. A stretch that still has over 15 m in
  shallow cells is traced again on the 10 m grid from [ADR 0002][adr2]'s
  coastline, with the shallow cells at full detail. It keeps the points where
  lines meet outside the shallows, so routes can still change lines there.

NOAA charts are in the public domain, so the list is committed as
`scripts/mesh/us-shoals.json` and the build does not need the charts.

Cells cannot show which side of a buoy to pass, so two places are drawn from
the charts and pinned by tests:

- **Skagit Bay.** A fixed line keeps west of the red marks, from Saratoga
  Passage to Hope Island. NOAA charts 5.4 m or more along it. It has no entry
  in the tidal-pass table.
- **Padilla Bay.** Legs north from Anacortes and La Conner go between
  Huckleberry Island Light 6 and Saddlebag Island Light 7.

Two channels also change because the harbour lines alone got them wrong:

- **Pickering Passage.** The line with that name ran up Case Inlet, 3 NM east
  of NOAA's current station. The passage now has its own line, and the old one
  is named for the west side of Case Inlet.
- **Roberts Bank.** Point Roberts to Steveston has no line of its own. The
  straight one crosses the bank for nearly the same cost as going round.

NOAA US5SEABI gives 54.8 m at both Tacoma Narrows central spans. The
planner uses 179.7 ft, rounding down so the 3 ft margin rules out a 177 ft mast.

## Updating the list

Unpack the NOAA ENC cells for the area (`https://www.charts.noaa.gov/ENCs/`)
into one directory. GDAL's `ogrinfo` must be installed, with NumPy, rasterio
and shapely.

```sh
python3 scripts/mesh/enc_shoals_test.py
python3 scripts/mesh/enc-shoals.py ENC_DIR
python3 scripts/mesh/open-water-depths.py --enc ENC_DIR
npm run mesh
```

## Consequences

Figures are for all 4,982 published legs, both ways, with a 50 ft mast.

- Water routes with over 200 m in charted US shallows fall from 1,380 to 548,
  and those with over 1 km from 460 to 20.
- Dashed legs fall from 224 to 190, and no leg loses its water route.
- Eighteen legs, counting both ways, are longer by over 1 NM or 10%. Shilshole
  to Skyline grows most, from 60.5 to 63.5 NM.
- Lines over ground that dries fall from 267 to 93. Most of what is left is in
  the Ship Canal, the Duwamish and the lakes, which the shoreline data closes
  and which are drawn straight across.
- Some harbours are themselves charted under 1.8 m on the way in, so their
  lines still cross shallow water: Port Madison, Penrose Point, Fair Harbor,
  Birch Bay and Hansville. Hammersley Inlet and Sequim Bay keep short shallow
  stretches of 100 m or less beside a deeper channel.
- This is a screen, not a chart review. Depths are at chart datum, so a minus
  tide leaves less, and charts can be out of date where bars move.

[adr2]: 0002-salish-mesh-from-rasterised-shoreline.md

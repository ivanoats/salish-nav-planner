# 0010. Screen Canadian routes against CHS NONNA depth grids

**Date:** 2026-12-28
**Status:** Proposed. First results are in the
[Canadian route review](../canadian-route-review.md).

## Context

The mesh comes from an 80 m shoreline raster and carries no soundings
([ADR 0002](0002-salish-mesh-from-rasterised-shoreline.md)). NOAA's vector
charts exposed shallow crossings on several US legs. The Canadian legs have
had no depth check.

Two sources were considered:

| Source | What it offers | Finding |
| --- | --- | --- |
| [CHS NONNA bathymetry][nonna] | Free depth grids at about 10 m and 100 m, referred to chart datum, with gaps | Use it offline to find shallow crossings. |
| [navcore-route-find][navcore] 0.7.0 | A Rust library that finds routes clear of charted land, shallows, rocks and wrecks | Not now. It reads vector charts from a GeoPackage, and the tool that makes that file is unpublished. NONNA has no land, rock or wreck objects to supply. |

The crate is AGPL-3.0-only. Running it offline as a separate tool would not
change the planner's license. Building it into the hosted app would bring in
the AGPL's terms. Reconsider it if we get Canadian vector charts and a way to
convert them.

## Decision

Screen the mesh with [nonna-review.py](../../scripts/mesh/nonna-review.py),
using the 2.1336 m threshold from
[ADR 0006](0006-anacortes-bellingham-edge.md). Treat a shallow result as a
reason to check that line against a current chart. Correct lines in separate
changes, because each one rebuilds the mesh.

A line without a finding is still unreviewed. NONNA has gaps, may omit
hazards, and is not a navigational product. The script reports missing data
as unknown. It samples the centreline at half the finest cell size, so it can
miss a cell that the line only clips at a corner. It does not check the width
of the channel or the tide.

## Running the screen

Download GeoTIFF tiles from the [CHS data portal][portal] into
`data/nonna-canada-bc/`, which Git ignores. Install NumPy and rasterio, then
run:

```sh
python3 scripts/mesh/nonna_review_test.py
python3 scripts/mesh/nonna-review.py --positive up --json /tmp/nonna-report.json data/nonna-canada-bc
```

In the NONNA-100 GeoTIFFs downloaded on 2026-12-28, values are heights, so
use `--positive up`. The mid Strait of Georgia reads about -349, and the
matching CHS text files list the same depths as positive. Check again if CHS
changes the product. The script stops if a file does not declare a nodata
value or is not in EPSG:4326. It reads one directory, not its subdirectories,
and the `*_Intensity` rasters in a CHS download are not depths.

## Data terms

The [NONNA licence][licence] says the data shall not be used for navigation
and that CHS copyright may not be passed to a third party. We have no
licence to redistribute the grids, so keep them out of this repository. Any
published product derived from them needs the notice in clause 7 of that
licence.

[nonna]: https://open.canada.ca/data/en/dataset/d3881c4c-650d-4070-bf9b-1e00aabf0a1d
[navcore]: https://crates.io/crates/navcore-route-find
[portal]: https://data.chs-shc.ca/
[licence]: https://api-proxy.edh-cde.dfo-mpo.gc.ca/catalogue/records/d3881c4c-650d-4070-bf9b-1e00aabf0a1d/attachments/CHS_NONNA_LICENCE-LICENCE_NONNA_DU_SHC.pdf

# 0010. Route and screen Canadian legs with CHS NONNA depth grids

**Date:** 2026-12-28
**Status:** Accepted for development. Results are in the
[Canadian route review](../canadian-route-review.md).

## Context

The mesh comes from an 80 m shoreline raster and carries no soundings
([ADR 0002](0002-salish-mesh-from-rasterised-shoreline.md)). NOAA's vector
charts exposed shallow crossings on several US legs. The Canadian legs have
had no depth check. US waters are covered by
[ADR 0012](0012-us-depths-from-noaa-charts.md).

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
reason to check that line against a current chart.

Use the same threshold when tracing. A step into a shallow cell costs as much
as five extra cells of deep, open water, so a line goes round a shoal when the
way round is short and crosses it when there is no other way in. The cost is
finite because many harbours are shallow, and because a 111 m cell in a narrow
pass is often mostly bank. The shoreline stays a hard limit. A cell without
data counts as unknown and costs nothing extra.

Simplification compares the length inside marked cells before and after
each shortcut. It splits at every cell boundary. For the final rounded
geometry the builder records an extra cost per segment equal to five times
the fraction over shallow cells. The graph search multiplies distance by
one plus this cost in either direction. Published distances stay unchanged.
Reviewed lines and the charted Swinomish line carry no depth penalty.

For US-only trips the builder traces a second network on the same shoreline
without depths. It excludes Canadian harbour spurs and harbour edges to
avoid routing through Canadian marina entrances. The mesh stores this
network as line IDs where geometry matches and coordinates otherwise.
The client builds its index on the first US-only leg. Removing the depth
cost alone would still leave depth-dependent junctions in the graph.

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
python3 scripts/mesh/nonna-review.py --positive up --json /tmp/nonna-report.json \
  data/nonna-canada-bc/Bathymetry
```

In the NONNA-100 GeoTIFFs downloaded on 2026-12-28, values are heights, so
use `--positive up`. The mid Strait of Georgia reads about -349, and the
matching CHS text files list the same depths as positive. Check again if CHS
changes the product. The script stops if a file does not declare a nodata
value or is not in EPSG:4326. It reads one directory, not its subdirectories,
and the `*_Intensity` rasters in a CHS download are not depths.

## Building with the depths

The build reads a list of shallow cells, made from NONNA-100 tiles:

```sh
python3 scripts/mesh/nonna_shoals_test.py
python3 scripts/mesh/nonna-shoals.py --positive up data/nonna-canada-bc/Bathymetry
python3 scripts/mesh/open-water-depths.py --positive up \
  --nonna data/nonna-canada-bc/Bathymetry
npm run mesh
```

The two lists, `shoals.json` and `open-water.json` in `data/nonna-canada-bc/`,
are NONNA data and stay out of Git. Without them `npm run mesh` stops,
because the shallow routes would come back. Set `MESH_WITHOUT_DEPTHS=1` to
bypass them even if they exist.
Use a separate working directory for this comparison, since both builds
write the same output file.

## Data terms

The [catalogue record][nonna] releases NONNA under the
[Open Government Licence – Canada][ogl], which allows adapted works if the
source is credited. The record also points to the CHS licence below. We follow
both: the About page carries the full CHS notice and the licence link, the
footer links to it, and the mesh file names the source in its metadata.

The [NONNA licence][licence] says the data shall not be used for navigation
and that CHS copyright may not be passed to a third party. Do not redistribute
the grids: keep them out of this repository. The notice comes from its clause
7. Keep it on the site for as long as the mesh uses these depths.

[nonna]: https://open.canada.ca/data/en/dataset/d3881c4c-650d-4070-bf9b-1e00aabf0a1d
[navcore]: https://crates.io/crates/navcore-route-find
[portal]: https://data.chs-shc.ca/
[ogl]: https://open.canada.ca/en/open-government-licence-canada
[licence]: https://api-proxy.edh-cde.dfo-mpo.gc.ca/catalogue/records/d3881c4c-650d-4070-bf9b-1e00aabf0a1d/attachments/CHS_NONNA_LICENCE-LICENCE_NONNA_DU_SHC.pdf

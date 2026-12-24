# 0006. Preserve the chart-reviewed route from Anacortes to Bellingham

Status: Accepted as a limited exception to
[ADR 0002](0002-salish-mesh-from-rasterised-shoreline.md).

## Context

The shoreline raster treats the Padilla Bay flats as open water. Both
raster-traced approaches crossed areas that failed the chart depth screen.
Bellingham and Squalicum share a mesh node, so the shortest-path search
could still select the other approach if we fixed only one edge.

## Decision

Use the same 15 chart-reviewed points for the edges from Anacortes to
Bellingham and Squalicum. Reverse their order for the return trip.
The [mesh builder](../../scripts/build-mesh.ts) takes the line directly
from [reviewedHarbourEdge](../../scripts/mesh/harbour.ts), preserving the
turns between Huckleberry and Saddlebag islands and the approach east of
the Bellingham Bay anchorage. Keep the published distance for trip timing.
All other edges retain the routing rules in ADR 0002.

The first and last coordinates must exactly match the planning positions.
If either endpoint moves, the build stops. Review the entire line against
the charts before updating it. Adding a connector or falling back to the
raster would introduce a segment that nobody has checked.

## Verification and maintenance

Follow the [offline fixture procedure](../gpx-route-verification.md#offline-regression-fixture)
when chart editions or updates change. The [fixture generator](../../scripts/mesh/anacortes-depths.py)
verifies the NOAA chart file hashes and derives depth coverage from the
charts in fixed geographic windows, independently of the mesh. Review new
chart data before changing the expected hashes and regenerating the fixture.

The [regression tests](../../src/application/__tests__/harbour-approaches.test.ts)
require continuous coverage at the 7 ft (2.1336 m) threshold along both
mesh edges and the exported route in both directions. They retain the four
original violations as controls. A straight line between endpoints also
fails because it leaves the verified coverage.

This screen checks the centreline only. It establishes no lateral clearance
and leaves the [GPX release criteria](0005-gpx-route-export.md) unchanged.

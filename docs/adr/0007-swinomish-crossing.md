# 0007. Require the reviewed Swinomish crossing for La Conner to Oak Harbor

Status: Accepted for development. The [depth review][review] remains open.

## Context

The published 16.3 NM trip bends around Whidbey Island. Its length exceeds
the planner's upper bound for inferring a bridge from straight segments
between endpoints and a span. The table has no via note for Rainbow Bridge.
The graph therefore omitted a fixed span, and the map rejected the mesh
line as inconsistent. Adding the bridge alone would have allowed export
of a line that crosses charted land.

## Decision

Extend the [fixed-edge exception](0006-anacortes-bellingham-edge.md) to
this pair. Store the unordered pair on Rainbow Bridge so the graph applies
the masthead margin before route selection. Store the six neighbouring
pairs that also leave La Conner by the south end and that the heuristic
misses. Otherwise a rig too tall for the direct leg detours under the same
bridge through Cornet Bay. Those pairs have no reviewed line, so they stay
approximate. For Lopez Island, apply the crossing only to the leg via
Deception Pass. The Guemes Channel alternative leaves to the north.
Retain the mileage heuristic for other pairs. Keep the two
planning positions distinct from dock names in the itinerary and GPX.

The builder checks both endpoints and marks fixed lines as reviewed. A leg
with a chart-confirmed crossing requires a marked line keyed by those exact
positions. Reverse the points for the return trip. If the line is missing,
including with an older cached mesh, show approximate geometry and block
the download. A shorter path through other raster edges could cut across
the bends. The existing span and passage checks still apply.

## Consequences

The planning positions also move the connecting edges at both harbours.
The review only covers the direct pair. Recheck changed endpoints, bends
or charts against the exported GPX before updating the regression test.
A reviewed line records a geometry decision. It provides no guarantee of
depth at transit or lateral clearance.

[review]: ../gpx-route-verification.md#la-conner-to-oak-harbor

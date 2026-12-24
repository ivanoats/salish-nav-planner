# 0009. Draw Swinomish Channel from the charts

Status: Accepted for development. The [depth review][review] remains open.

## Context

The mesh traces lines through 80 m raster cells. The dredged cut in
Swinomish Channel is about 30 m wide. A painted patch kept the channel open
in the raster, but the traced lines crossed 1.9 to 2.8 km of charted land on
14 exportable legs from La Conner. [ADR 0007](0007-swinomish-crossing.md)
fixed the Oak Harbor leg alone.

## Decision

Keep the channel closed in the raster and emit it as a fixed line from the
NOAA charts, from Padilla Bay to Skagit Bay. Reuse the reviewed Oak Harbor
points for the south end. Add a charted line for the north end and one along
the deep side of Skagit Bay towards Deception Pass.

Join the two ends to the network like harbours. La Conner is a point on the
line. A published leg from La Conner names the end it leaves by, follows the
fixed points to that end, and is traced through the raster from there. The
build stops when a new La Conner leg has no named end.

Add the Highway 20 crossing at the north end to the bridge list, with the
overhead cable's 71 ft as its clearance. Store the northbound pairs that the
mileage heuristic misses, as ADR 0007 does for Rainbow Bridge.

For La Conner to Port Angeles and Victoria, include the fixed passage
even though the published mileage exceeds the raster tracing limit.
Prefer these direct legs in route selection and destination ranking
when the mast clears. Combining shorter table entries via Cornet Bay
or the bridge bypasses the reviewed bends. A stale mesh must block
export. The Victoria approach still needs Canadian chart review.

Use the actual distance along the displayed track to the south entrance
whenever it includes that vertex. The general Swinomish marker projects
onto La Conner itself for many southbound legs. Keep the northern exit
separate. Use the six-minute Skagit Bay series as an approximate proxy.

Reject any mesh line past La Conner that misses the charted ends of the
channel. A mesh cached before this change has lines there that cross land.
List the railway swing bridge with Highway 20, since a leg passes both or
neither, and show the depth note on every exact line under Rainbow Bridge.

## Consequences

Every route through the channel shares one line, so one chart check covers
them all. A chart change needs an edit to `scripts/mesh/swinomish.ts` and a
mesh rebuild. A test pins the points and rejects any other line in the cut.

Some legs that only pass nearby also moved, because the network now joins
Skagit Bay in deep water. Anacortes to Freeland and Bellingham to Tacoma
no longer cross land. One published Everett to Point Roberts leg (77.1 NM)
and Blaine to Tacoma became approximate, so their export is blocked.

The stored pairs require a reviewed line before export. If the Rainbow
Bridge false positive on northbound legs is fixed, revisit them.

[review]: ../gpx-route-verification.md#other-la-conner-legs

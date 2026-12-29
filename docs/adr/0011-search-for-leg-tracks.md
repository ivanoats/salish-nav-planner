# 0011. Search the network for a track that fits each leg

**Date:** 2026-12-28  
**Status:** Accepted for development

## Context

[ADR 0004](0004-consistent-route-tracks.md) checks the shortest network path
after finding it, and falls back to a straight dashed line on any
disagreement. With a 50 ft mast, 1,406 of 4,982 legs (counted in both
directions) fell back, and every one of those lines crossed land. The path
was usually sound. The disagreement came from one of these:

- The shortest path missed a passage that the leg names.
- The path went under a bridge that the graph had not put on the leg.
- The graph had guessed a bridge, from a straight line passing within 1.5
  nautical miles, that the water route does not pass.
- The marker for a passage was on land or in the wrong channel, so no path
  could come within 1 nautical mile of it.

## Decision

Keep the shortest path when it agrees with the leg. Otherwise search again
with the named passages and known bridges as points to reach, in whichever
order is shortest. The 1 and 0.25 nautical mile tolerances, the reviewed
crossings and the Swinomish guard are unchanged.

Accept a searched track only if all of these hold:

- It passes every named passage and every bridge that the route table, a
  chart review or the Ship Canal rule puts on the leg.
- It goes under no fixed span that the mast does not clear.
- Its length is within 25% of the published mileage, or 1 nautical mile.
- It does not retrace its own path to touch a point, or go under a bridge and
  back out along a second line close to the first.

When the shortest track turns back along its own line, close those steps in
one direction, then in the other, and search again, up to three times. The
limits above still apply to what it finds.

Look for one track that avoids bridges not on the leg and one that may pass
them. Use the first unless the second fits the published mileage better by
more than 1 nautical mile. Always preferring the first would send Everett
to Poulsbo around Bainbridge Island, though the mileage points to Agate
Passage.

The accepted track sets the bridges shown for the leg. Drop a guessed fixed
bridge only when the track is within 15% of the published mileage. A longer
track suggests that the tables did go under it. Port Ludlow to Port Townsend
is published as 13 NM, and is 13.8 by the canal but 15.8 around Marrowstone
Island. A 25% limit would recover 22 more legs, all 15 to 25% too long.

Deception Pass and Canoe Pass lie either side of one island. A track counts
only the nearer of the two.

When a fixed span is too low and the network offers no way round of about
the published length, remove that hop and plan again. Route choice, listed
bridges and the drawn track then agree. Before the network loads, the plan
still relies on the graph's guesses and shows dashed lines.

Place passage markers at the NOAA current station where one lies in the
passage. This moved seven markers, including President Channel, which was
on Orcas Island. Hale Passage has a station at each end, so its marker is
midway. The Swinomish marker moved onto its charted channel, which also
puts the Highway 20 bridges on 44 legs that name the channel.

Move Wollochet Bay to the position OpenStreetMap gives for the bay. The old
correction was ashore on the Narrows side, so routes reached it without
passing the Tacoma Narrows Bridge. The bay lies behind the bridge, and the
published mileages from Gig Harbor, Dockton and Tacoma now match.

Draw the Port Townsend Canal from the chart, as [ADR 0009][adr9] does for
Swinomish Channel, because the raster closes it. Corridors in Port Townsend
Bay and Oak Bay meet its ends, and one along the east side of Marrowstone
Island serves taller rigs. The bay corridor stays 300 m or more west of the
naval restricted area off Walan Point (33 CFR 334.1270).

Close the raster round two dangers that the coastline leaves out and that
NOAA's charts put under traced lines here: Colvos Rocks, and a dangerous wreck
in Port Townsend Bay. Only reviewed waters have such entries, so other lines
can still pass over charted rocks. Tests hold every line 120 m from the wreck
and 250 m from the middle of the rocks. Port Ludlow to Sucia Island went close
by the rocks and now stays clear of them.

Join the lines west of Deception Pass in open water, over 1 NM from the
bridge. The lines south to Admiralty Inlet and north to Rosario Strait only met
under the bridge, so trips between them went in and straight back out. US5SEAQH
charts 18.2 m or more along the join, which uses points already on those lines.
Rejecting the old tracks and adding the join leaves Port Townsend to Anacortes
at 34.2 NM, against 30.7 NM published.

Move the Lawrence Point marker 3 NM, to just off the point as NOAA charts it.

Read "Port Townsend" as a passage off Point Wilson, not a call at the town.
With the canal drawn, the town pulled legs such as Shilshole to Victoria
through it, 4 NM longer than staying outside. The published mileages fit the
outside route.

[adr9]: 0009-swinomish-channel-from-charts.md

## Consequences

- Dashed legs fall from 1,406 to 224 at 50 ft. No leg lost its track.
- Two of the 1,182 recovered legs still cross more than 50 m of land. They
  use a network line in the Duwamish Waterway that already did.
- With masts of 30, 50, 54, 55, 56, 60, 68, 72, 140, 160 and 200 ft, no drawn
  track passes a fixed span that the mast does not clear. The canal bridge
  takes 54 ft and stops 55.
- A mast too tall for the only way in now has no route. Above 176 ft that
  closes Puget Sound south of the Tacoma Narrows. Above 197 ft it closes
  Vancouver Harbour. Planning can then take a few seconds.
- A tall mast can still be sent round a guessed bridge that the water route
  avoids, because the graph filters on its guesses first.
- The remaining dashed legs need new network lines or a chart review, or
  name points that only an out-and-back detour reaches.

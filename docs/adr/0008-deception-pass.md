# 0008. Use the reviewed Deception Pass line and sampled currents

Accepted for development.

## Context

The Cornet Bay to Port Townsend export crossed two shoals. Its graph
counted both nearby spans and used 21.7 NM to estimate arrival along
a longer track. The current model called a strong following ebb fair.
See the [dated review](../gpx-route-verification.md#cornet-bay-to-port-townsend-via-deception-pass).

## Decision

Require the reviewed mesh edge in both directions and for both halves
split at the Deception Pass waypoint. Use 24.5 NM for the full route,
1.1 NM to the pass and 23.4 NM onward. Correcting the whole leg alone
made the planner prefer a 21.8 NM shortcut through the waypoint.

Use the main span's lower charted clearance. Skip the adjacent Canoe
Pass proximity match only for reviewed main-span pairs. Keep the named
Deception Pass constraint on other legs to catch tall-rig detours.

For NOAA PUG1701 bin 33, request six-minute velocities alongside
published slack times. Use linear interpolation within the samples.
Warn when the magnitude exceeds the 2 kt benchmark before considering
direction. Other stations retain their turning-point model.

## Consequences

The graph mileage and reviewed vertices need checking together whenever
the corridor changes. This adds one cached request for Deception Pass.
Missing samples can leave an ETA without a prediction. A missed window
warns in the planner and does not change the geometry-only GPX file.

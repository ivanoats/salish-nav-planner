# 0016. Route for the boat's draft

**Date:** 2026-12-30
**Status:** Accepted for development

## Context

The planner took a mast height but no draft. Shallow water only made a line cost
more while the network was built, with one limit of 1.8 m for every boat.

NOAA's charts give depth in bands, such as 6 to 12 ft. A boat that needs 8 ft may
or may not float there, and the chart does not say which.

## Decision

Keep NOAA's bands on the lines and compare them with the boat when a trip is
planned.

- **What the boat needs.** The draft plus 2 ft under the keel, at chart datum.
  The tide is not added. The draft box takes 0 to 15 ft and starts at 6.
- **Data.** `segmentDepths` gives the bands under each segment in US waters that
  start under 17 ft. A rock, wreck or obstruction counts for about 40 m around
  it, with no upper depth.
- **Water that may be too shallow** costs up to six times as much, so a
  track goes round it where that is short. If it still crosses, the leg says how
  much, where the worst is, and what the chart gives.
- **Water that is too shallow throughout** is closed, except within half a mile
  of either end. The entire shallow stretch must fit inside the approaches.
  Reviewed routes and lane repairs use the same rule.
  Many harbours are charted shallower than the boats in them. A
  leg with no other water of about the right length is dropped, like one under a
  bridge that is too low.
- **Deeper ways.** The lines were traced for one boat, so many clip a shoal beside
  a deep channel. `deepen.ts` searches the charts within 1 km of each shallow
  stretch and adds a line where it finds much better water. It keeps to charted
  water, off structures and out of areas closed to entry. It leaves Swinomish
  Channel, Skagit Bay and the Port Townsend Canal as drawn from the charts.
  Reject detours that cross the OSM shoreline, including narrow breakwaters
  missed by the depth grid. If the detour is too long, keep the usual route
  with a warning only when it passes the hard depth limits.

Canadian waters have no depths here. NOAA's stop at the border, and publishing
CHS depths needs a separate decision on their licence.

A link keeps the draft as `f`. Older links have none and get 6 ft.

## Consequences

The rebuilt network has 658 lines with charted depths and 208 deeper ways.
The build keeps short encounters, including those spread across several
segments. A warning marks the shallowest encounter. A missing depth entry can
mean deep water or missing coverage.

### Published legs

4,104 published legs, one way each, with a 50 ft mast, against the same boat with
no draft set. 112 of them have no water route either way.

| Draft | Legs lost | Over 1 NM longer | Longest increase | With a warning | Warned over 0.5 NM from the ends |
| --- | --- | --- | --- | --- | --- |
| 4 ft | 16 | 0 | 0.9 NM | 1,288 | 252 |
| 6 ft | 16 | 11 | 1.8 NM | 1,935 | 749 |
| 8 ft | 16 | 27 | 7.9 NM | 2,003 | 711 |
| 10 ft | 16 | 27 | 7.9 NM | 2,028 | 711 |
| 11 ft | 232 | 76 | 6.5 NM | 1,939 | 716 |

- The 16 legs all go to South Park, on the Duwamish. The traced line crosses the
  shore beside the East Waterway, so the depth limit closes it. No deeper way
  replaces it: the East Waterway has fixed bridges with no charted clearance, and
  the grid closes the mouth of the West Waterway. That mouth is a safety zone (33
  CFR 165.1340) in force only when the Coast Guard gives notice, so the way is
  open. [ADR 0017](0017-waters-with-low-bridges.md) draws it.
- An 11 ft draft needs 13 ft, so every 6 to 12 ft band away from the ends closes.

### Two-way checks on 2026-12-30

We screened the direct legs in both directions with a 50 ft mast and drafts
of 6 and 11 ft. We used [NOAA ENC cells](https://www.charts.noaa.gov/ENCs/ENCProdCat.xml)
with updates applied, taking the largest available scale first and using
dredged areas before depth areas. We checked land, drying areas, structures,
obstructions and depth bands against the returned tracks. Distances below
are per direction. These checks cannot establish navigable clearance.

| Leg | Result |
| --- | --- |
| Port Townsend to Blakely Island Marina via Thatcher Pass | No land, structure or drying hits. The depth band leaves clearance uncertain for 172 m near the entrance in US5WA1HN. |
| Port Townsend to Friday Harbor | No land, structure, drying or shallow-band hits at either draft. |
| La Conner to Oak Harbor | US5SEAPI has 29 m in a 1.8 to 3.6 m band. The 6 ft draft gets a warning and the 11 ft draft is blocked. |
| Sandy Point to Bellingham | Inside the approach, 196 m is below the 8 ft requirement and 357 m below 13 ft. US5WA1KO still warrants a warning. |
| Blaine to Active Pass | US5WA1NO shows shoreline construction at the marina. The 11 ft route also intersects an obstruction area for 305 m in US4WA1LI. NOAA coverage leaves 14.58 NM unchecked at 6 ft and 10.51 NM at 11 ft. |

## Rebuilding

Unpack the NOAA ENC cells for the area as for
[ADR 0012](0012-us-depths-from-noaa-charts.md#updating-the-list).

```sh
npm run mesh:coastline  # if the coastline cache is missing
python3 scripts/mesh/enc_depths_test.py
python3 scripts/mesh/enc-depths.py ENC_DIR
npm run mesh:depths
```

`us-depths.json` is committed. `npm run mesh` ends with the last step.
Repeat that step after regenerating traffic lanes to refresh their depths.

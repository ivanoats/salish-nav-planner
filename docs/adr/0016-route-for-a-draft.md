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
  of either end. Many harbours are charted shallower than the boats in them. A
  leg with no other water of about the right length is dropped, like one under a
  bridge that is too low.
- **Deeper ways.** The lines were traced for one boat, so many clip a shoal beside
  a deep channel. `deepen.ts` searches the charts within 1 km of each shallow
  stretch and adds a line where it finds much better water. It keeps to charted
  water, off structures and out of areas closed to entry. It leaves Swinomish
  Channel, Skagit Bay and the Port Townsend Canal as drawn from the charts.

Canadian waters have no depths here. NOAA's stop at the border, and publishing
CHS depths needs a separate decision on their licence.

A link keeps the draft as `f`. Older links have none and get 6 ft.

## Consequences

Figures are for 4,104 published legs, one way each, with a 50 ft mast. They
compare a boat with that draft to one with no draft set. 112 of the legs have no
water route either way.

| Draft | Legs lost | Over 1 NM longer | Longest increase | With a warning | Warned over 0.5 NM from the ends |
| --- | --- | --- | --- | --- | --- |
| 4 ft | 0 | 0 | 1.0 NM | 1,102 | 261 |
| 6 ft | 0 | 14 | 4.0 NM | 1,765 | 582 |
| 8 ft | 0 | 30 | 7.9 NM | 1,841 | 539 |
| 10 ft | 0 | 30 | 7.9 NM | 1,871 | 539 |

- With the default draft, 44% of the legs have a warning. Most are on the way
  into a harbour, where the chart gives a band and not a sounding.
- With no draft, no leg gains or loses a water route from the added lines.
  Seven legs get over 0.2 NM longer, by up to 1.8 NM, and 29 get shorter.
- The network file grows from 232 to 266 KB compressed.
- Lines with a chart review keep their course. They can carry a warning.
- A segment with no entry is deep or has no charted depth. The planner cannot
  tell which, so no warning does not mean deep water.

This is a screen, not a chart review. Depths change, and a minus tide leaves less.

## Rebuilding

Unpack the NOAA ENC cells for the area as for
[ADR 0012](0012-us-depths-from-noaa-charts.md#updating-the-list).

```sh
python3 scripts/mesh/enc_depths_test.py
python3 scripts/mesh/enc-depths.py ENC_DIR
npm run mesh:depths
```

`us-depths.json` is committed. `npm run mesh` ends with the last step.

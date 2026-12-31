# 0017. Draw the waters where bridges decide the way

**Date:** 2026-12-30
**Status:** Accepted for development

## Context

The network is traced on a raster of the shoreline, which knows nothing about
bridges. Where a bridge has one narrow opening, the lines went wrong:

- **Duwamish.** Lines to South Park crossed Harbor Island. The planner also had
  South Park Marina about 1 NM short of its place, which is just above the South
  Park Bridge.
- **Lake Washington.** Lines to the south lake ran through the pontoons of the
  520 and I-90 floating bridges.
- **Ship Canal.** Lines from Lake Union to Portage Bay cut over land at Eastlake.
  They missed the University and I-5 bridges, so no trip from the locks into the
  lake had a track.

`obstructions.json` also lacked 18 bridges and cables that lines pass under.

## Decision

- **Draw these waters from the charts.** `bridged-waters.ts` holds the lines, and
  `npm run mesh:bridges` puts them in the network and takes out every line that
  crosses a barrier there. Later build steps respect the same barriers.
- **South Park by the West Waterway.** Low fixed bridges close the East Waterway.
  The West Waterway passes the Spokane Street swing bridge, the railroad bridge
  and the First Avenue South and South Park bridges. All four open.
- **Two ways to the south lake.** The west channel of 520 (44 ft) with the east
  end of I-90 (29 ft), or the east span of 520 (67 ft) with the East Channel
  bridge (71 ft).
- **Take the new bridges from the track alone.** `trackOnly` stops the planner from
  guessing them from a straight line between harbours. `withinNm` narrows the
  distance that counts as passing under a span, where other trips run close by.
- **Name the bridge in a named passage.** A tall boat in Pickering or Hale Passage
  got a rough line and no warning when another way was about as long. The leg is
  now blocked by the bridge, and the planner looks for another trip.
- **Lift bridges have a top.** `openClearanceFeet` is the height with the span open.
  A taller boat is blocked: 50 ft at Chambers Bay, 138 ft at 11th Street in Tacoma.

Clearances are NOAA's, in feet at mean high water, except Chambers Bay, which is
from the Coast Guard's [2018 rule][chambers]. First Avenue South uses the 22 ft
at the sides of its channel, not the 39 ft at the center.

[chambers]: https://regulations.justia.com/regulations/fedreg/2018/05/24/2018-11102.html

## Consequences

4,104 published legs, one way each, against the network of ADR 0016, no draft set:

| Mast | Now blocked by a bridge | Now have a track |
| --- | --- | --- |
| 20 ft | 2 | 17 |
| 50 ft | 23 | 15 |
| 65 ft | 32 | 12 |
| 80 ft | 47 | 12 |

- The newly blocked legs go under a fixed bridge that is too low: Fox Island,
  Harstine, Stretch Island, 520, I-90, the East Channel, or the Manette and
  Warren Avenue bridges in Bremerton. The planner then finds other stops where
  it can. A 65 ft mast has no way to the south lake with the 3 ft margin.
- At drafts of 6 and 10 ft no leg is lost to depth. ADR 0016 lost 16, all to
  South Park.
- Above First Avenue the best water is a strip 16 m wide with 9.5 ft or more, and
  the rest of the channel has as little as 4.3 ft. South Park stays open at any
  draft, with a warning.
- The First Avenue South and South Park bridges stay shut for most boats at weekday
  rush hours. Their notes say so, but the timetable does not allow for it.
- `bridged-waters.ts` must change by hand if a bridge or a dredged channel does.

Sources: NOAA ENC cells US5SEAEL, US5SEAEM, US5SEAFL, US5SEAFM, US5SEAFN, US5SEAGK,
US5SEAGL and US5SEAGM; [33 CFR 117.1041](https://www.ecfr.gov/current/title-33/section-117.1041);
[Seattle's list of movable bridges](https://www.seattle.gov/transportation/projects-and-programs/programs/bridges-stairs-and-other-structures/bridges).

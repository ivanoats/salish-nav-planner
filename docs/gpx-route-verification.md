# GPX route verification

[Issue #53][issue-53] requires separate checks for file fidelity and route
quality. Keep `ENABLE_GPX_EXPORT` unset in production while either check has a
release blocker.

## Format and import

Vitest checks UTF-8, GPX 1.1 schema validity, route-point order, stop names,
and all-or-nothing eligibility. The tests validate offline with `xmllint
--nonet` and the [Topografix XSD][topografix-xsd]. The [vendored
copy][vendored-copy] matches the [schema mirror][schema-mirror] at blob
`d9441f6b6967ccda2fcf672140cb1e71ebb2deca`. The Playwright spec checks the
downloaded bytes and compares every coordinate with the map after the final
destination changes.

For a review run, set `ENABLE_GPX_EXPORT=1` on the Next.js server and download
each eligible fixture. In OpenCPN, use **Route & Mark Manager → Import GPX**,
open each route's properties, and inspect its bends and daily endpoints at
chart scale. Export the imported routes from the same manager and compare day
count, ordered route points, names, and endpoint positions against the
original within 1 m. Record the version, platform, route point limit or tested
lower bound, and whether the app joins points directly or recalculates.
[OpenCPN import and export
instructions][opencpn-import-and-export-instructions]

On 2026-11-12, `xmllint` accepted the generated round trip, Active Pass,
Deception Pass, tall-mast detour, and 76-point Sidney → Bellingham files. GDAL
3.13.3 read the round trip as two routes with 30 points and the long file as
one route with 76 points. OpenCPN 5.14.0 on macOS could not start with an
isolated profile in the local environment. Its import, re-export, and point
limits were pending at that time. See the later import results below.

## Release review on 2026-12-31

**Keep production export off.** OpenCPN preserved the exported geometry.
The Canadian passages still lack independent navigational chart review,
and 482.4 m on the long route remain in depth bands spanning the 7 ft
threshold. The shoreline backlog outside these benchmarks is tracked in
[issue #98](https://github.com/ivanoats/salish-nav-planner/issues/98).

### Import results

On macOS, OpenCPN 5.14.2 imported the benchmark bundle into Route & Mark
Manager as editable routes. The two travel days remained separate. Re-export
preserved the ordered points, named stops and route titles, with no evidence
of recalculation or truncation. Maximum coordinate displacement rounded to
0.000000 m in both runs.

| Mesh | Routes | Total points | Sidney to Bellingham | Out-and-back control |
| --- | ---: | ---: | ---: | ---: |
| main at 1674454 | 9 | 390 | 71 | 141 |
| Rebuilt | 9 | 379 | 69 | 137 |

The control repeats the long route in reverse, omitting the duplicate turn.
141 points is a tested lower bound. The actual limit, other devices and a
visual check of every bend at chart scale remain unverified. The control
is for import testing only.

With the local locations and edges installed, run from the repo root.
The script prints a new temporary directory. The bundle prefixes route
titles to distinguish the two mast heights. Individual files retain
their original names.

```sh
folder=$(node --conditions=react-server --import tsx scripts/gpx-benchmarks.ts) || exit 1
echo "$folder"
xmllint --nonet --noout --schema src/application/__tests__/fixtures/gpx-1.1.xsd "$folder"/*.gpx
# Import GPX53.gpx, select only GPX53- routes, export as checked.gpx.
python3 scripts/compare-gpx.py "$folder"/GPX53.gpx "$folder"/checked.gpx
```

Use Python 3.10 or later. All 16 generated files passed XSD validation.
Input SHA-256 values for this run were as follows.

```text
e3fe00cc812e29db7097c61a40f55807b9c68b6abe7ded1c7db45b35bd92014e  locations.geojson
ac5e5201ffb00597522fe67d634fcd86f66bef920f8de4a71af294150e86d0ed  edges.json
c136761c7f545b0929b85255cc4dc3ace0f05833d1846497ec2722cae7ad8fb1  salish-mesh.json
```

### Rebuilt route measurements

Use the November 12 vessel, date and time below. Distances are in NM.
GPX is the length of the exported segments projected to UTM 10N. The
generator also prints spherical length, which differs slightly. Only the
reference column reports an independent plot. Dashes mark missing plots.

| Trip | Points | Planner | GPX | Reference | Result |
| --- | ---: | ---: | ---: | ---: | --- |
| Anacortes to Bellingham | 15 | 15.90 | 16.020 | - | Round trip also matched both directions. |
| La Conner to Oak Harbor | 34 | 16.30 | 16.626 | - | See survey check below. |
| Cornet Bay to Port Townsend | 23 | 24.50 | 24.507 | 24.459 | Missed outbound current window. |
| Port Townsend to Port Ludlow, 50 ft | 35 | 12.90 | 14.518 | - | Canal via Port Hadlock. The route follows channel turns, 12.5% over table mileage. |
| Same, 60 ft | 27 | 35.10 | 34.215 | - | Via Sandy Hook around Marrowstone. |
| Point Roberts to Montague Harbour | 24 | 18.40 | 18.363 | - | 16.181 NM outside reviewed NOAA coverage. |
| Sidney to Bellingham | 69 | 41.40 | 44.530 | - | Via Orcas and Blakely. 7.547 NM outside reviewed NOAA coverage. |

Every reverse GPX exactly reversed the forward coordinates. Screen the
whole line against the largest-scale available Washington ENC coverage
first, clipping by M_COVR and removing overlaps. Apply updates with GDAL.
Check land, structures, obstructions, rocks, wrecks, overhead features and
restricted areas. Give dredged areas priority over depth areas. None of
the revised benchmark lines intersected mapped OSM shoreline or NOAA land,
drying areas or entry prohibitions in the data examined. Other restrictions
remain. Line intersection does not measure lateral clearance.

- The direct Port Townsend to Port Ludlow chord hit land in US5SEALG.
  The 17.6 m span meets 53 ft at chart datum and fails 63 ft. Only the
  shorter route crossed it.
- The Swinomish line still has 28.9 m in a 1.8 to 3.6 m band in US5SEAPI.
  Repeating the two south entrance survey checks below in both directions
  gave minima of 13.09 ft (542 soundings) and 11.02 ft (552 soundings).
  These are observations at survey time. Conditions can change.
- At Deception Pass the station distances were 1.011 and 1.008 NM.
  Both estimates round to 08:10 PST. [NOAA PUG1701, bin 33][dp-series]
  gave 4.65 kt ebb, exceeding 2 kt. Return at 11:55 met the window at
  0.51 kt ebb.
- On main, Sidney to Bellingham measured 55.035 NM against 39.1 NM
  planned. It crossed 306.2 m of the Bird Rock closure in US5WA1HK and
  16.5 m of drying areas in US5WA1JN. The Orcas to Matia table edge
  claimed 3.7 NM for a 10.1 NM straight line. Using the measured 17.7 NM
  passage changes the itinerary. The separate Matia approach now stops
  offshore and Wasp Passage bends west of the closure.
- Sidney and Montague previously sampled below 7 ft in
  [NONNA-100](adr/0010-canadian-depth-screen.md). The Point Roberts
  approach included 298.5 m of uncertain depth. All three now stop
  offshore. Along the revised Active Pass and Sidney trips, NONNA samples
  covered the portions outside the NOAA screen. Minimum available samples
  were 8.731 m and 5.793 m respectively. The grid cannot establish hazard,
  current or navigational clearance. US5WA1HL, US5WA1HN and US5WA1IP still
  have 84.6, 337.2 and 60.6 m of uncertain depth on the Sidney trip.
  The nearest SOUNDG points in the respective cells are 21.9, 71.2 and
  54.9 m away from those segments. Their depths of 3.3, 23.7 and 3.3 m
  cannot establish a minimum along the line.

### Chart and mesh records

[NOAA catalog](https://www.charts.noaa.gov/ENCs/ENCProdCat.xml) editions
and applied update numbers for the cells used in the comparison follow.

- Edition 1, update 0 includes US4WA1KH, US4WA1KJ, US4WA1LI, US5SEAEJ,
  US5SEAEK, US5SEAGJ, US5SEAHK, US5SEAIJ, US5SEAIK, US5SEAJK, US5SEAKG,
  US5SEAKH, US5SEAKI, US5SEAKJ, US5SEAKK, US5SEALG, US5SEALH, US5SEALI,
  US5SEAMG, US5SEAMH, US5SEANF, US5SEANG, US5SEAOF, US5SEAOG, US5SEAOH,
  US5SEAOI, US5SEAOJ, US5SEAPI, US5SEAPJ, US5SEAQH, US5SEAQI, US5SEAQJ,
  US5SEASI, US5WA1EO, US5WA1FO, US5WA1HK, US5WA1HL, US5WA1HM, US5WA1HN,
  US5WA1II, US5WA1IJ, US5WA1IK, US5WA1IN, US5WA1IO, US5WA1JN, US5WA1JP,
  US5WA1JQ, US5WA1JR, US5WA1KM, US5WA1KN, US5WA1KO, US5WA1KR, US5WA1NN,
  US5WA1NO.
- Edition 1, update 1 includes US5SEAFJ, US5SEAFK, US5SEAGK, US5SEARI,
  US5WA1IP, US5WA1IQ.
- Edition 1, update 2 includes US5SEAJH.
- Edition 2, update 0 includes US4WA1KI.

The rebuild retained the south Lake Washington junction from #96 and
extended the raster path to reach South Park. Three other regression
tracks changed in both directions. Kingston to Blake Island still measured
16.788 NM with complete NOAA depth coverage. Blaine to Active Pass still
measured 25.510 NM with the same two shoreline construction hits and
1,285 m of uncertain depth. Tsehum Harbour to Victoria changed from 24.829
to 24.727 NM with no missing or shallow NONNA samples. None of the three
crossed the sampled OSM shoreline. These comparisons leave #98 open.

## Route benchmark fixtures

Initial review on 2026-11-12. Use one travel day per case except the explicit
round trip. Set wind-aware routing off, 6 kt, 3–8 hours per day, and departure
at 08:00 Pacific on 2026-11-12. The review vessel has 5 ft draft, requires 2
ft under-keel margin, and uses a 50 ft mast with a 3 ft air-draft margin
unless noted. Use chart datum for the first depth screen, then evaluate actual
tidal height and clearance datum at ETA.

| Case | Planner input and intended corridor | Expected warning or control |
| --- | --- | --- |
| Open water | Anacortes → Bellingham via the open-water approach to Bellingham Bay | Verify shoreline and marina entrances. Explain mileage deviation above 10%. |
| Tight turn | La Conner → Oak Harbor via the south approach of Swinomish Channel | Verify channel bends, charted shoals, and Rainbow Bridge clearance. An approximate leg must block GPX. |
| Dated pass | Cornet Bay → Port Townsend via Deception Pass | Compare ETA, direction, and speed with NOAA PUG1701, bin 33. Flag transit outside a benchmark window of absolute predicted current at most 2 kt. Record missed windows and timing error. |
| Bridge detour | Port Townsend → Port Ludlow, 60 ft mast, via open water around Marrowstone Island | Reject the fixed Port Townsend Canal span if charted clearance is below the 63 ft requirement. Compare with the shorter canal route at 50 ft and with a direct endpoint chord as a land-crossing control. |
| Canadian channel | Point Roberts → Montague Harbour via Active Pass | Verify the pass against CHS chart 3473 and adjacent cells for complete coverage. Check CHS station 07527 if measuring current. |
| Unreachable stop | Synthetic Playwright dataset, Anacortes → Friday Harbor with no graph edges to Friday Harbor | Identify Day 1 as unreachable and emit no file. |
| Round trip | Anacortes → Bellingham → Anacortes, two days, Round trip on | Preserve both day endpoints and the reverse passage. |
| Long import | Sidney → Bellingham | Check all 76 observed points on import and re-export. |

Chart references: [NOAA ENC][noaa-enc], [NOAA regional current
stations][noaa-regional-current-stations], [CHS chart 3473][chs-chart-3473]
(edition 2020-01-10, notice 2026-03-27), and [CHS Active Pass
currents][chs-active-pass-currents].

### Initial measurements

Distances are planner mileage and the sum of the GPX segment distances.
Independent charted distances, dock-to-water approaches, and depths, rocks,
spans, and timing at chart scale still need review. For each dated case, log
the station, independently estimated ETA, predicted current at both ETAs, and
whether the fixture's transit window is missed. Record the chart cell, edition
and update, datum, and applicable clearance at each vessel constraint.

| Case | Planner NM | GPX NM | Initial result |
| --- | ---: | ---: | --- |
| Open water | 15.90 | 18.87 | +18.7%. The Bellingham end intersects charted land in NOAA ENC US5WA1KR (edition 1/update 0). |
| Tight turn | 16.30 | — | The required La Conner → Oak Harbor leg resolved to approximate geometry. Export blocked. |
| Dated pass | 21.70 | 22.81 | +5.1%. Planner ETA at Deception Pass was 08:09 Pacific. Port Townsend approach intersects charted land in US5SEAMG (edition 1/update 0). See the [dated recheck](#cornet-bay-to-port-townsend-via-deception-pass) below. |
| Bridge detour | 35.10 | 46.63 | +32.8%. The 50 ft case used the canal at 12.90 NM and produced approximate geometry. The 60 ft case avoided the canal but the resulting route via Sandy Hook crosses charted land in US5SEAKL (edition 1/update 1). |
| Canadian channel | 18.40 | 18.72 | +1.7%. Independent CHS geometry, depth, and timing checks are pending. |

The preliminary shoreline screen intersected the full GPX polylines with the
`LNDARE` polygons from local NOAA ENCs using GDAL. It independently flagged
the direct detour chord in US5WA19M (edition 17/update 1). The detour's land
intersection in US5SEAKL runs from roughly 47.94544° N, 122.35630° W to
47.95570° N, 122.39360° W. NOAA cell US5WA17M (edition 22/update 0) shows the
same crossing. This segment belongs to `spur-sandy_hook` and appears in
multiple generated route edges. The screen also found smaller crossings near
Port Townsend and Bellingham.

Scraped data and geometry snapshot for the measured runs, recorded as SHA-256:

| File | SHA-256 |
| --- | --- |
| `locations.geojson` | `e3fe00cc812e29db7097c61a40f55807b9c68b6abe7ded1c7db45b35bd92014e` |
| `edges.json` | `ac5e5201ffb00597522fe67d634fcd86f66bef920f8de4a71af294150e86d0ed` |
| `salish-mesh.json` | `1d59c74b76262f287017e7716cf63105ea7738cb1d2a54d3607f9592ab08e92c` |

### Bridge detour recheck

On 2026-11-16, the rebuilt mesh used charted offshore planning points at
Cultus Bay and Point Hudson. The Sandy Hook harbour connection dropped from
3,053 m to 32 m. The Port Townsend departure cleared Point Hudson's south
breakwater. Both points must fall inside water cells when rebuilding the
mesh. The points represent approaches to the harbours.

The 60 ft case still routed Port Townsend → Sandy Hook → Port Ludlow,
with 35.10 NM in the planner and 34.14 NM along the track (GDAL, UTM zone
10N). Both legs used mesh geometry. NOAA ENC US5SEALG (edition 1/update 0)
charts the canal bridge at 17.6 m (57.7 ft), below the 63 ft requirement.
The detour avoided the bridge. The 50 ft control still chose the 12.90 NM
canal route and used approximate geometry for its canal leg.

GDAL 3.13.3 intersected the full 60 ft track with the NOAA ENC features. The
11 detailed cells covered the entire line. The track intersected no land
(`LNDARE`), shoreline construction (`SLCONS`), bridge, rock, wreck, or
obstruction features. Depth and dredged areas covered the full track. The
lowest area depth bound was 5.4 m at chart datum in US5SEAJH, above the
7 ft benchmark. The direct endpoint chord still intersected charted land.
The cells used for the detour were US5SEAJH (edition 1/update 2)
and US5SEAJJ, US5SEAJK, US5SEAKH, US5SEAKI, US5SEAKJ, US5SEAKK, US5SEALH,
US5SEALI, US5SEAMG, and US5SEAMH (edition 1/update 0).

The same scraped dataset was used for the recheck. The rebuilt mesh SHA-256
is `a4f417df22a355062883f4853e857b615d16fe80e9667d2cb24a5ed85ef8338b`.
Production export stays disabled while the other route and importer checks
are pending.

### La Conner to Oak Harbor

**Geometry corrected and south entrance survey checked on 2026-12-24.** The
direct trip now follows Swinomish Channel under Rainbow Bridge, turns
through Hole in the Wall and leaves the dredged channel for Skagit Bay.
It ends between Oak Harbor aids 10 and 11. Neither endpoint includes a
marina transit. [ADR 0007](adr/0007-swinomish-crossing.md) explains why
the graph needs the fixed span and the mesh needs the reviewed bends.

![Old mesh crossing land and revised route through the cut, with the
uncertain depth interval enlarged at right](images/swinomish-review.png)

| Measure | Result |
| --- | --- |
| Previous mesh edge | 1,864 m on charted land. The planner showed approximate geometry and blocked export. |
| New GPX, both directions | 34 points, in reverse order on return. Both files passed the GPX 1.1 schema. |
| Distance | 16.626 NM along the GPX in UTM 10N, 2.0% above the published 16.30 NM. Independent charted reference distance pending. |
| Charted land, shoreline construction, rocks, obstructions, wrecks, pontoons, piles, mooring facilities, pylons, overhead pipes and restricted areas | Zero centreline intersections. Nearest sounding below 7 ft was 34 m away. |
| Dredged cut | 2.6 m charted for a 30.4 m width. The first 19 outbound points and all intervening segments lie within the dredged area. |
| Overhead | One fixed span at 22.8 m and two cable crossings at 27.7 m. The benchmark requires 53 ft (16.15 m). |

The six [NOAA ENC][noaa-enc] cells below cover the complete line at
1:12,000. All were edition 1, update 0. The screen uses the lowest
intersected depth or dredged area bound at chart datum.

| Cell | Lowest bound (m) |
| --- | ---: |
| US5SEAQJ | 2.6 |
| US5SEAPJ | 2.6 |
| US5SEAPI | **1.8** |
| US5SEAOJ | 5.4 |
| US5SEAOI | 9.1 |
| US5SEAOH | 3.6 |

Just west of the dredged limit, **28.9 m** of the track intersect
US5SEAPI feature `022620963017BCA6` (1.8–3.6 m). The lower bound falls
0.3336 m short of the 2.1336 m requirement. The upper bound cannot settle
the question. A nearby sounding cannot establish continuous coverage.
NOAA also flags shifting channels across the Skagit flats. The closest
charted pile along the cut was about 8 m from the line. This screen
establishes no safe lateral margin.

#### South entrance survey

**Keep the existing line.** The two most recent Seattle District
[eHydro](https://experience.arcgis.com/experience/5d0c66327d1049a3937b269002fb7c77)
condition surveys for CENWS_SW_01_SWC met the 7 ft benchmark on this
interval. The GPX crosses it from 48.361629° N, 122.554625° W to
48.361551° N, 122.554997° W. The result applies in either direction
wherever the planner uses this same segment.

| USACE survey archive | Soundings within 10 ft of the segment | Shallowest observed depth at MLLW |
| --- | ---: | ---: |
| [24–26 February 2025][sw25] | 542 | 13.09 ft |
| [10–12 March 2026][sw26] | 552 | 11.02 ft |

The check projects the NOAA intersection into the survey files' NAD83(2011)
Washington North coordinates (EPSG:6597, US survey feet). It uses positive
depths from each full-resolution `_A.XYZ` file and includes both ends.
In each survey, 2 ft circles around the soundings cover the whole line.
This tests sample spacing in the projected data. It cannot establish
position accuracy, depth between samples or safe width for a vessel.

The [March survey sheets][sheets] use MLLW. The accompanying channel
condition report gives **8.6 ft** for the middle half of stations 0+00
to 125+32 and only **0.2 ft and 6.2 ft** for the outer quarters across
that reach. Those reach minima and the local sample minimum describe
different areas. Keep the shoaling warning. Check current conditions
before transit and repeat this comparison when a new survey appears.

[sw25]: https://ehydroprod.blob.core.usgovcloudapi.net/ehydro-surveys/CENWS/CENWS_DIS_SW_01_SWC_20250226_CS_E_6_3_378.ZIP
[sw26]: https://ehydroprod.blob.core.usgovcloudapi.net/ehydro-surveys/CENWS/CENWS_DIS_SW_01_SWC_20260312_CS_E_6_3_379.ZIP
[sheets]: https://ehydroprod.blob.core.usgovcloudapi.net/ehydro-surveys-pdf/CENWS/CENWS_DIS_SW_01_SWC_20260312_CS_E_6_3_379.PDF

#### Dated clearance screen

At 6 kt from 08:00 PST on 2026-11-12, without current corrections, the
GPX reaches Rainbow Bridge after 0.90 NM (08:09) and the uncertain band
after 3.84 NM (08:38). [Coast Pilot 10, chapter 7, paragraphs 388–389][cp10]
describes the cut and gives 75 ft over the central 275 ft of the bridge.
[La Conner station 9448558][datum] places MHW 9.43 ft above MLLW.
Its [predicted high][tide] was 10.598 ft at 07:59. Using that high as
a screening case reduces nominal clearance to about 73.8 ft, above the
53 ft requirement. The planner uses nominal clearance and the masthead
margin. It does not adjust the span for predicted water level.

For this pair the planner projects the Swinomish transit onto the western
limit of the dredged channel. The general pass marker lies north of La
Conner. At the benchmark speed and departure time, the displayed
track gives 08:38 outbound and 10:08 on return. Both estimates
use NOAA current station PUG1628 in Skagit Bay as a proxy. The itinerary
labels that timing approximate and displays the depth limitation alongside
Rainbow Bridge clearance.

The La Conner tide station supplies high and low predictions. Do not apply its high
as a measured tide at the south entrance. A local depth or water-level
check at transit is still needed. Keep production export disabled.

[swin-review]: https://github.com/ivanoats/salish-nav-planner/pull/69#pullrequestreview-6501196679

#### Reproduce the Swinomish review

Export one day in each direction using the benchmark settings. Extract
the six NOAA archives to one `ENC_ROOT`, preserving the cell directories.
Save the two linked survey ZIPs unchanged in one directory. Use Python
3.11+, GDAL 3.7+ with S-57 support, Shapely 2.1+, NumPy and pyproj.

```sh
python3 scripts/mesh/swinomish-review.py /path/to/ENC_ROOT outbound.gpx return.gpx /path/to/surveys
```

The script checks the chart hashes, complete segments, crossing heights
and soundings. Omitting the survey directory runs only the NOAA check
and leaves the interval open. The full run checks archive hashes and
rejects a sampling gap or a sounding below the benchmark within 10 ft.
A changed
chart, missing coverage, new hazard intersection or changed depth gap
requires review. The offline test pins the reviewed coordinate sequence
in both directions. Run the chart check before changing its digest.

[cp10]: https://nauticalcharts.noaa.gov/publications/coast-pilot/files/cp10/CPB10_C07_WEB.pdf#page=24
[datum]: https://tidesandcurrents.noaa.gov/datums.html?id=9448558
[tide]: https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?product=predictions&application=salishnavplanner&begin_date=20261112&end_date=20261112&datum=MLLW&station=9448558&time_zone=lst_ldt&units=english&interval=hilo&format=json

### Port Townsend Canal

The mesh line follows the middle of the dredged area in NOAA ENC US5SEALG
(edition file SHA-256 `f9263b28…6a87`), then runs to deeper water in Port
Townsend Bay and Oak Bay. GDAL and Shapely (UTM zone 10N) intersected its
1.9 NM with the chart features on 2026-12-29:

- The canal part stays inside the middle half of the dredged area, charted at
  4.0 m. The outside quarters are charted at 3.6 m. Beyond the canal the lowest
  area depth bound is 3.6 m, and most of the line is in 9.1 m or more.
- It keeps 45.7 m from charted land. The nearest shoreline construction is
  40.6 m away and the nearest rock 52.9 m.
- It passes under the SR 116 bridge, charted at 17.6 m (57.7 ft), and an
  overhead cable charted at 27.4 m (89.9 ft).

The chart warns of strong tidal current anomalies in the canal, and reported
shoaling beside it in 2005. This is a chart screen, not a survey. Water levels
and currents at the time of transit still need checking.

### GPX recheck after PR #83

On 2026-12-29, after rebuilding the depth-aware mesh from #85, I checked
both directions of each trip against the active
[NOAA ENCs][noaa-enc] with updates applied. The check intersected complete
exported lines with chart features, using the most detailed available
`M_COVR` coverage and removing exclusions. The following tracks had no
land or shoreline construction crossings and continuous `DEPARE` or
`DRGARE` coverage with a lower bound of at least 7 ft (2.1336 m).

| Trip | Mast (ft) | GPX (NM) | Result |
| --- | ---: | ---: | --- |
| Port Hadlock to Port Ludlow | 54 | 9.76 | Via the canal |
| Port Hadlock to Port Ludlow | 55 | 38.92 | Around Marrowstone Island |
| Port Townsend to Port Ludlow | 54 | 14.51 | Via Port Hadlock and the canal |
| Port Townsend to Port Ludlow | 55 | 34.16 | Around Marrowstone Island |
| Port Townsend to Orcas | 50 | 35.80 | No Deception Pass bridge crossing or reversal |
| Edmonds to Shilshole | 185 | 9.28 | Day one of the destination change test |
| Shilshole to Oak Harbor | 185 | 42.81 | Reachable replacement on day two |

The canal routes cross the 17.6 m bridge and a 27.4 m cable in US5SEALG.
The detours cross neither. US5WA1HL, US5SEAGK and US5SEAOH respectively
showed shallow areas at Orcas, Shilshole and Oak Harbor. Before this
change, the #85 tracks clipped 51.5 m of a 1.8 m area at Orcas, 14.4 to
16.8 m of a 0.5 m dredged area at Shilshole, and 203.2 m of a 1.8 m
area at Oak Harbor.

All 47 changed approaches passed the same depth screen through their
offshore junctions, including 24 at Orcas, 19 westbound departures at
Shilshole and four at Oak Harbor. The Oak Harbor spur now follows the
charted channel to the south before joining the Penn Cove corridor.
The tests in `charted-trips.test.ts`
pin the GPX points in both directions. Recheck changed tracks before
updating those digests.

### Tracks changed by open water lines

[ADR 0015](adr/0015-straight-lines-across-open-water.md) shortened six tracks
that the tests pin or describe. On 2026-12-30 I compared each with the NOAA
ENCs before updating its digest, using the most detailed chart for each
stretch. The Canadian miles were compared with the NONNA-100 grids.

| Trip, 50 ft mast | Before (NM) | After (NM) |
| --- | ---: | ---: |
| Port Townsend to Orcas | 38.98 | 35.80 |
| Anacortes to False Creek | 76.88 | 69.28 |
| Tsehum Harbour to Victoria | 26.49 | 24.81 |
| Friday Harbor to Port Angeles | 47.53 | 36.78 |
| Friday Harbor to Sekiu | 76.94 | 66.74 |
| Port Ludlow to Sequim | 32.2 | 31.03 |

None crosses charted land or an area closed to entry, or passes within 50 m of
a charted rock, wreck or obstruction less than 3 m deep. Only Port Ludlow to
Sequim crosses water charted under 5 m: 1,148 m of a 1.8 m area, the same as
before. In False Creek the track crosses 16 NONNA cells listed as shallow,
against 15 before, all on the line that was already there.

### Shilshole to Longbranch via Narrows Marina

US5SEABI gives
54.8 m at both central Tacoma Narrows spans. With 3 ft for gear the
planner permits a 176 ft mast and blocks 177 ft and taller on this trip.
At 185 ft the day picker skips the apparently available route through
Gig Harbor and offers Oak Harbor instead.

The 176 ft control on commit `3676774` failed the depth screen in
both directions. The track crossed 14.8 m of a 0 m lower-bound area at
Narrows Marina (US5OLMDH) and 335.6 m
of a 1.8 m area at Longbranch (US5OLMDF), including two pontoon crossings.
The track also crossed a 9.1 m obstruction in US5OLMDH.

The rebuilt route joins at the Narrows Marina offshore approach
(47.24950, -122.56500) and ends in Filucy Bay (47.20900, -122.75000).
Both are offshore planning points. The marina entrance and the final
run to the Longbranch floats are outside this check. The line crosses
the traffic lanes south of West Point on one segment, passes east of
Blake Island, follows Colvos Passage and passes south of the obstruction.

On 2026-12-29 I repeated the NOAA screen above on the exported GPX
in both directions with 50 ft and 176 ft masts. All four tracks used
the same 33 points, reversed on return. The 38.96 NM centreline
(WGS84 ellipsoid) had continuous depth coverage of at least 7 ft and
no intersections with charted land, shoreline construction, pontoons,
wrecks, underwater rocks or obstructions. It crosses two 60.9 m
overhead cables in US5SEABJ, both central bridge spans in US5SEABI
and a regulated navigation area in US5SEAGK.

The 14 cells used were US5SEAGK, US5SEAGJ, US5SEAFK, US5SEAFJ,
US5SEAEK, US5SEAEJ, US5SEADJ, US5SEACJ, US5SEACI, US5SEABJ,
US5SEABI, US5OLMDH, US5OLMDG and US5OLMDF. Recheck the actual GPX
after mesh changes. A shorter path through shared vertices can leave
the reviewed line and cut across the obstruction.

The checks above do not assess transit permissions, traffic, tide or
current. Charted regulated areas intersect the tracks, including the
Admiralty Inlet Entrance naval restricted area on the Orcas trip.

### Kingston offshore approach

On 2026-12-29 I checked the complete GPX tracks from Kingston to Blake
Island and Edmonds in both directions with a 50 ft mast. With either
lane setting, the old Kingston point on `75c15d4` put 18.17 m of each
track inside a 1.8 m depth area in [NOAA ENC US5SEAIJ](https://www.charts.noaa.gov/ENCs/US5SEAIJ.zip).

The new point at 47.79160, -122.49800 lies about 196 m southeast of the
old one in Appletree Cove, in an area with a 5.4 m lower depth bound.
The itinerary and GPX label it **Kingston (offshore approach)**. The
check ends there and excludes the final run into the marina.

| Trip, both directions | Usual GPX (NM) | Right-angle option (NM) | With the option enabled |
| --- | ---: | ---: | --- |
| Kingston to Blake Island | 16.70 | 16.79 | Outside the traffic lanes |
| Kingston to Edmonds | 4.78 | 5.19 | Crosses both lanes on one segment in US5SEAIK |

All eight exports had continuous charted depth coverage of at least
7 ft (2.1336 m) and no intersections with land, shoreline construction,
pontoons, wrecks, underwater rocks or obstructions. Each return track
reversed the outbound points exactly. The first nautical mile of each
of the 24 Kingston mesh connections also passed the depth and land checks.

I applied updates with GDAL and intersected full segments within the
coverage of ten 1:12,000 cells from the December 29 NOAA catalog,
excluding no-coverage polygons. The cells were US5SEAEJ, US5SEAEK,
US5SEAFJ, US5SEAFK, US5SEAGJ, US5SEAGK, US5SEAHK, US5SEAIJ, US5SEAIK
and US5SEAIL. Distances use the WGS84 ellipsoid. Both trips intersect
charted ferry routes and regulated areas. These checks do not assess
traffic, permissions, tides or currents.

### Other La Conner legs

**Land crossings corrected on 2026-12-24. Depth review remains open.** The
[PR review][swin-review] found exportable lines that crossed 1.9 to 2.8 km
of charted land on legs from La Conner to these 14 harbours: Coupeville,
Everett, Langley, Mukilteo, Edmonds, Kingston, Freeland, Bremerton, Tacoma,
Sandy Hook, Point Defiance, Lopez Island, Port Angeles and Victoria.

The dredged cut is about 30 m wide and the raster cells are 80 m, so every
traced line cut the bends. The channel now comes from the charts, and all
routes through it share those points. [ADR
0009](adr/0009-swinomish-channel-from-charts.md) records the choice.

| Measure | Result |
| --- | --- |
| Charted land and drying area on the 14 lines | 0 m within the cells screened. |
| Charted below the 2.1336 m requirement | 28.9 m on the 13 legs that leave by the south end, at the [surveyed interval](#south-entrance-survey). Coupeville has another 158 m at its own harbour. Lopez Island has none inside those 14 cells. |
| Length against the published figure | Coupeville 18.3 NM (17.4 published), Everett 37.7 (34.4), Lopez Island 27.3 (26.6). |
| Overhead at the north end | Two fixed Highway 20 spans at 22.8 m and a cable just north of them at 21.9 m (71 ft). A railway swing bridge follows, 2.4 m when closed. |

The screen used 14 NOAA ENC cells, all around Skagit Bay, Saratoga Passage,
Deception Pass and Guemes Channel: US5SEANH, NI, NJ, OH, OI, OJ, PI, PJ,
QI, QJ, RH, RI, RJ and SI. That screen covered individual legs. The planner can
choose multiple legs and block approximate connections, including on
the Bremerton and Tacoma trips. See the extended review below.

An extended screen outside the initial cells found additional shallow
bands near Langley in US5SEALK. About 168 m on the direct Langley leg
and 121 m each on the direct Everett, Edmonds, Bremerton and Point
Defiance legs have depth-area lower bounds below 7 ft. The Lopez Island
approach also crosses about 429 m of such bands in US4WA1JI. These are
open depth checks for #53, separate from the two strait crossings below.

A rig too tall for Rainbow Bridge cannot leave by the north end either. An
earlier version of the planner offered that detour, because the Highway 20
crossings were missing from the bridge list. With the 3 ft margin, masts up
to 68 ft clear the north end and masts up to 72 ft clear the south end.

Northbound legs such as Anacortes and Bellingham still show Rainbow Bridge
by mistake, so they stay approximate and cannot be exported.

#### La Conner to Port Angeles and Victoria

Rechecked 2026-12-24 with the benchmark vessel. **Both directions miss
the 2 kt Deception Pass window.** These single-leg tests retain the whole
crossing to check the GPX. Port Angeles takes about 8 h 34 min at 6 kt,
longer than the normal eight-hour planning limit.

The previous two GPX files crossed 198.9 m of a 0–5.4 m depth band west
of the bridge in US5SEAQH, feature `0226254298D1BCA6`. The new lines reuse
the Cornet Bay passage south of Strawberry Island and north of Deception
Island. The outbound and return exports have exactly reversed coordinates
and pass the GPX 1.1 schema.

| Destination | Table NM | Planner NM | GPX NM in UTM 10N | Points |
| --- | ---: | ---: | ---: | ---: |
| Port Angeles | 46.0 | 51.4 | 51.463 | 55 |
| Victoria outside Ogden Point | 41.1 | 43.6 | 43.665 | 57 |

The Port Angeles GPX exceeds the table by 11.9%. It follows the channel
bends and rounds Deception Island before crossing the strait. The planner
uses spherical distances rounded to tenths. Victoria now ends outside the
Ogden Point breakwater for every trip. The planner excludes the final
1.34 NM of the previous track through the harbour.

The [NOAA ENC][dp-enc] check used US5SEAPI, US5SEAPJ, US5SEAQH, US5SEAQI,
US5SEAQJ, US5WA1BE, US5WA1BF, US5WA1FL, US5WA1FN and US5WA1FO with
US4WA1IG, US4WA1IH, US4WA1JH and US4WA1JI outside that detailed coverage.
All were edition 1, update 0 except US4WA1IG update 1 and US4WA1JI
update 4. There were no land, rock, wreck or obstruction intersections
in coverage. The lower bridge and cable clearances are 22.8 m and
27.7 m respectively, above 53 ft at chart datum. The routes intersect
traffic lanes and regulated navigation areas. Check traffic, restrictions,
tides and actual clearance separately.

Both routes share the [surveyed 28.9 m interval](#south-entrance-survey)
where the NOAA lower bound alone falls below 2.1336 m. NOAA
covers the entire Port Angeles line but ends near 123.185° W on the
Victoria line. **10.51 NM still need Canadian navigational chart review.**
Keep production GPX export disabled.

#### Victoria approach and traffic lanes

The former 11.10 NM beyond NOAA coverage included the Middle Harbour.
[CHS Sailing Directions PAC 201, chapter 2, paragraph 76][pac201]
describes the keep-right buoys between Shoal and Laurel points. The old
track passed about 46–75 m north of [light buoys 1–5][lights] in both
directions. One reversible line cannot serve both boat lanes. The new
endpoint at 48.41240° N, 123.39951° W is an existing vertex about 320 m
from the Ogden Point breakwater light. It marks the end of the planning
line. It is not a holding area, berth or harbour entry instruction.
Use the [Transport Canada traffic scheme][vic-traffic] for the harbour
and seaplane rules. The seven incident edges and the Victoria spur have
no intersections with the local OSM shoreline.

Off Trial Islands the old track turned between two traffic lanes. It
crossed the first mapped centreline 43.87° off perpendicular. The
revised track crosses both on one straight segment, 0.63° and 0.20°
off perpendicular in UTM 10N. The one-degree regression tolerance only
detects geometry changes. [Rule 10(c)][rule10] concerns vessel heading
when crossing is unavoidable. A plotted track cannot account for set,
traffic or the actual heading. The route also crosses mapped ferry routes.

The [Open Waters chart catalog][ow-catalog] listed only NOAA on review.
The [CHS 3440][vic3440] and [3412][vic3412] previews show the approaches
and harbour layout. Their last listed notices were 2026-10-09 and
2026-07-03 respectively. Preview resolution cannot establish clearance.
A separate visualisation check found continuous Open Waters Seascape
metric depth polygons at zoom 13 along the revised approach. The zoom 8
source footprints show the Geological Survey of Canada Pacific model and
overlapping NOAA CUDEM. These models cannot rule out isolated hazards.
Verify soundings, rocks, wrecks, obstructions, restrictions and traffic
boundaries against current corrected Canadian charts before sign-off.

Map checks used [© Open Waters: Seamap](https://openwaters.io/charts/seamap/)
tiles ([ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)),
[© OpenStreetMap contributors](https://www.openstreetmap.org/copyright)
and [© Open Waters: Seascape](https://openwaters.io/charts/seascape/).

[pac201]: https://publications.gc.ca/collections/collection_2026/mpo-dfo/Fs74-68-2026-8-eng.pdf
[lights]: https://www.notmar.gc.ca/publications/list-lights/pac/pac180-en
[vic-traffic]: https://tc.canada.ca/en/marine-transportation/ports-harbours-anchorages/port-victoria/public-port-victoria-traffic-scheme
[rule10]: https://laws-lois.justice.gc.ca/PDF/C.R.C.%2C_c._1416.pdf#page=22
[ow-catalog]: https://tiles.openwaters.io/charts/catalog.json
[vic3440]: https://charts.gc.ca/charts-cartes/charts-cartes-eng.asp?num=3440
[vic3412]: https://charts.gc.ca/charts-cartes/charts-cartes-eng.asp?num=3412

#### November 12 current comparison

Each trip starts at 08:00 PST at 6 kt over ground. Times below are
planner ETAs rounded to minutes, with the [NOAA Skagit Bay proxy][sw-current]
(PUG1628 bin 13, 10 ft) and [Deception Pass][dp-series] (PUG1701 bin 33,
18 ft) one-minute predictions at those minutes. The planner uses
six-minute samples and published slack times. The interpolated magnitudes
were within 0.02 kt of these predictions.

| Trip | Swinomish south entrance | Deception Pass |
| --- | --- | --- |
| Either outbound | 08:38 flood 1.71 kt | 09:38 ebb 4.92 kt |
| From Port Angeles | 15:56 ebb 0.83 kt | 14:57 flood 2.97 kt |
| From Victoria | 14:37 ebb 1.22 kt | 13:38 flood 2.97 kt |

The south entrance lies 3.831 NM along the GPX. Independent projected
outbound times are 08:38 and 09:38. From Port Angeles the independent
times are 15:56 and 14:57. From Victoria they are 14:38 and 13:39
(1.21 kt ebb and 2.98 kt flood). Both return trips miss the 11:23–12:55
window before the 15:53–17:31 window. The outbound trip misses the
05:03–06:25 window before the 11:23–12:55 window. A following current
still triggers the warning. These are predictions at stations, and the
Skagit Bay station cannot establish the actual current in the cut.

Export both directions as `la_conner-port_angeles.gpx`,
`port_angeles-la_conner.gpx`, `la_conner-victoria.gpx` and
`victoria-la_conner.gpx`. With the dependencies above, run the pinned
NOAA chart check before updating the route digests. Include the final
directory argument for the independent lane check against Open Waters
Seamap ways 231513147 and 231513155. GDAL needs the z/x/y tile path.
The tile is live, so investigate changes before accepting new geometry.

```sh
mkdir -p seamap/12/645
curl -fsSL https://tiles.openwaters.io/seamap/12/645/1417.pbf -o seamap/12/645/1417.pbf
python3 scripts/mesh/strait-review.py /path/to/ENC_ROOT /path/to/gpx seamap
```

[sw-current]: https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?product=currents_predictions&application=salish-nav-planner&station=PUG1628&bin=13&begin_date=20261112&end_date=20261112&time_zone=lst_ldt&interval=1&units=english&format=json

### Cornet Bay to Port Townsend via Deception Pass

Reviewed 2026-12-24 for #53 with the vessel and departure above.
**The 08:00 departure misses the current window.** The chart review
covers the planning line between approach points. It excludes dock
access, live traffic, weather, set, drift and the room needed to turn.

![The old line cuts shoals at Cornet Bay and Deception Island. The revised line passes north of the island.](images/deception-review.png)

The pre-change export crossed 54 m of the 0–1.8 m depth band at Cornet
Bay and 199 m west of the bridge. The new line starts offshore, rounds
the Cornet Bay shoal, crosses the main span and passes north of Deception
Island. It avoids the charted military practice area and naval areas 1
and 2 off Whidbey. It crosses both Admiralty traffic lanes on one
southwest leg and ends seaward of the Point Hudson breakwater. Check
traffic and applicable orders separately. The line intersects the
regulated navigation area and the [Admiralty naval area][admiralty].
The chart flags dangerous currents. [Coast Pilot 10, chapter 7][pass-pilot]
recommends slack water and describes eddies even then.

#### Depth and clearance

The nine [NOAA ENC][dp-enc] cells are US5SEAMG, US5SEANF, US5SEANG,
US5SEAOF, US5SEAOG, US5SEAQH, US5SEAQI, US5WA1EO and US5WA1FO,
edition 1, update 0. Every segment of the 23-point GPX has depth-area
coverage with a lower bound of at least 2.1336 m at MLLW. No segment
intersects charted land, shoreline structures, rocks, wrecks, lateral
marks or underwater obstructions. The nearest sounding below 7 ft lies
81 m from the line. That distance is to a point sounding, not the edge
of a shoal. The narrow Cornet Bay approach needs particular care.

US5SEAQH reports 31.6 m (103.7 ft) at MHW and 144 ft at center for
the main span. The planner uses 103 whole feet and a 3 ft masthead
margin. The route misses Canoe Pass. Four overhead cable records give
45.7 m twice and 67 m twice. At the 08:11 crossing, nearby [Bowman
Bay][dp-height] predicts about 1 ft above MHW, or [8.1 ft above
MLLW][dp-depth]. That leaves roughly 102.7 ft using the lower span
value against 53 ft required. This is a nearby tide prediction. Actual
water level at the bridge remains unknown. No tide credit was used
for depth.

#### Distance and current

The table gives 21.7 NM. The reviewed approach, island rounding and
traffic lane crossing bring the planner to 24.5 NM (+12.9%). The GPX
measures 24.507 NM in UTM zone 10N. A separate chart plot of the same
corridor measures 24.459 NM. The return file reverses every point.
Both files passed the GPX 1.1 schema.

At 6 kt over ground on 2026-11-12, the planner reaches [PUG1701][dp-station]
in 10.09 minutes. Projecting the station onto the separate plot gives
1.008 NM or 10.08 minutes, under one second difference for this fixed
speed calculation. Both round to **08:10 PST**. NOAA [one-minute
predictions][dp-series] give 4.65 kt ebb toward 277° true at both ETAs
(bin 33, depth 18 ft). The planner interpolates between 4.60 kt at
08:06 and 4.67 kt at 08:12. The previous 08:09 ETA also missed the
window at 4.64 kt ebb.

The morning minutes with absolute predicted current at most 2 kt run
05:03–06:25 and 11:23–12:55 PST. Arrival is 105 minutes after the first
window and 193 minutes before the next. NOAA [turning points][dp-turns]
put the ebb maximum at 09:11 (5.02 kt) and next slack at 12:06.
The return benchmark reaches the station at 11:55, inside the window
at 0.51 kt ebb. The threshold only tests the warning. It cannot establish
safe transit.

#### Reproduce the Deception Pass review

Export one day in each direction with the benchmark settings and
extract the nine ENC archives under a common root. Use the same GDAL,
Shapely and pyproj setup as the Swinomish review.

```sh
python3 scripts/mesh/deception-review.py /path/to/ENC_ROOT outbound.gpx return.gpx
```

The script checks pinned chart hashes and both the GPX and reference
plot. Repeat the review before changing the offline coordinate digest
in `deception-pass.test.ts`. See [ADR 0008](adr/0008-deception-pass.md).

[pass-pilot]: https://nauticalcharts.noaa.gov/publications/coast-pilot/files/cp10/CPB10_C07_WEB.pdf#page=22
[admiralty]: https://www.law.cornell.edu/cfr/text/33/334.1210
[dp-enc]: https://www.charts.noaa.gov/ENCs/ENCs.shtml
[dp-station]: https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations/PUG1701.json
[dp-height]: https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?product=predictions&application=salish-nav-planner&station=9448614&datum=MHW&begin_date=20261112&end_date=20261112&time_zone=lst_ldt&interval=6&units=english&format=json
[dp-depth]: https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?product=predictions&application=salish-nav-planner&station=9448614&datum=MLLW&begin_date=20261112&end_date=20261112&time_zone=lst_ldt&interval=6&units=english&format=json
[dp-series]: https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?product=currents_predictions&application=salish-nav-planner&station=PUG1701&bin=33&begin_date=20261112&end_date=20261112&time_zone=lst_ldt&interval=1&units=english&format=json
[dp-turns]: https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?product=currents_predictions&application=salish-nav-planner&station=PUG1701&bin=33&begin_date=20261112&end_date=20261112&time_zone=lst_ldt&interval=MAX_SLACK&units=english&format=json

### Shilshole to Illahee State Park via Agate Passage

Reviewed 2026-12-27 for #53. Both rows for route.0283 give 14.3 NM.
Only the Illahee row names Agate Passage. The unnamed duplicate let
tall rigs bypass the bridge check. The shortest mesh path went south
via Rich Passage. The former six-point approximation crossed about
15 m of the Shilshole breakwater, 3.87 NM of Bainbridge Island and a
shoreline structure at the park.

The planner now uses **14.9 NM**. Both GPX routes have 26 points in
opposite order and measure 14.871 NM in UTM 10N, about 4% longer than
the table. The route leaves through the south entrance, crosses both
Puget Sound traffic lanes on one leg, passes under Agate Pass Bridge
and stays east of the military practice area off Keyport. It ends at
the offshore approach to Illahee, east of the pier. It does not select
a berth or mooring. Without the reviewed mesh edge the planner omits
the line and blocks export.

The review used these 1:12,000 [NOAA ENCs][noaa-enc] with updates applied.
All six are edition 1. US5SEAFI, US5SEAGK and US5SEAHI have update 1.
US5SEAGI, US5SEAGJ and US5SEAHJ have update 0.

- Continuous chart and depth coverage in both directions. The lowest
  depth-area bound was 2.9 m in the Shilshole dredged area, against
  2.1336 m for 5 ft draft and 2 ft margin. The closest shallower
  sounding was 50.3 m away. No intersections with charted land, shore
  structures, rocks, obstructions, wrecks or the local OSM coastline.
- The track crosses within 6 m of the bridge polygon's centre. US5SEAHI
  gives 22.8 m over the middle 91.4 m. Use 74.8 ft rounded down in
  the graph. The 50 ft mast plus 3 ft allowance passes this screen.
  A 72 ft mast plus 3 ft exceeds it. Two overhead cable features give
  29.2 m and 32 m. The other two omit individual heights.
  [Coast Pilot 10, chapter 8, paragraph 363][agate-pilot] reports
  96 ft least clearance across the passage.
- The route retains the Ship Canal fairway and edge-shoaling caution,
  regulated navigation areas and both traffic lane crossings. The
  [PUG1501 station][agate-station] is just south of the bridge.
  Check actual tide, clearance, shoaling, current at transit, traffic
  and restrictions separately. This is a geometry screen for one pair,
  not a navigation clearance or a review of other Illahee legs.

Run the offline tests with
`npx vitest run src/application/__tests__/agate-passage.test.ts`.
For a chart recheck, use the real tables, wind off, one travel day,
50 ft mast and 6 kt. Export each direction locally as described above.
Extract the six cells into a common ENC_ROOT. With GDAL, pyproj and
Shapely 2.1 or later installed, run from the repository root

```sh
python3 scripts/mesh/agate-review.py ENC_ROOT shilshole.gpx illahee.gpx
```

The script checks base and update file digests, applies updates, checks
the reverse geometry and inspects every segment. A changed digest
requires a new chart review. The old six-point line and a chord across
the breakwater both failed the screen.

[agate-pilot]: https://www.nauticalcharts.noaa.gov/publications/coast-pilot/files/cp10/CPB10_WEB.pdf#page=332
[agate-station]: https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations/PUG1501.json?type=currentpredictions

### Bellingham approach recheck

On 2026-12-23, the exported Anacortes to Bellingham GPX on `2740281`
crossed 86.2 m of charted land on the final approach. GDAL intersected the
full route with NOAA ENC US5WA1KR (edition 1, update 0, 2026-04-14).
The affected land polygon has feature ID `022649F22C0EA1ED`. A straight
shortcut between two water points also crosses this polygon.

Bellingham and Squalicum Harbor use the same inner-harbour source position.
Both now end at the same offshore planning point, 48.752° N, 122.5085° W,
southwest of the entrance. The chart places the point in a 3.6 to 5.4 m
depth area at chart datum. Each location fix requires a mesh water cell.

![Dashed old track crosses land; solid track ends outside the harbour.][approach]

The dashed magenta line shows the original GPX. The solid green line shows
the corrected GPX. Chart background: NOAA ENC US5WA1KR, drawn with tile57
0.4.0. Both lines use the exported vertices.

| Measure | Original | Corrected |
| --- | ---: | ---: |
| Land intersection in US5WA1KR, metres (UTM 10N) | 86.2 | 0 |
| Full GPX polyline, NM (UTM 10N) | 18.88 | 18.60 |
| Planner distance, NM (published table) | 15.90 | 15.90 |

The corrected GPX intersects no shoreline construction in US5WA1KR.
The route still measures 17% longer than the published distance.
The offshore endpoint change accounts for 0.28 NM. Reconciling the remaining
difference with an independently charted route is pending.

The full-line screen found zero land intersections across seven band-5 cells:
US5SEARI and US5WA1IQ (edition 1/update 1), and US5SEARJ, US5SEASI,
US5WA1JQ, US5WA1JR and US5WA1KR (edition 1/update 0). US4WA1JJ (edition
2/update 0) covered the intervening band-5 coverage gap, also with zero
land intersections. At the Anacortes end, **three shoreline-construction
intersections required review**. Both GPX files intersected the same
US5SEARI features at the same points: `02261883B686BCA6`,
`022679801260BCA6` and `02260969EBC5BCA6`. Production GPX stays gated.

#### Reproduce the Bellingham regression check

Run `npx vitest run src/application/__tests__/harbour-approaches.test.ts`.
It uses the committed mesh, the synthetic route table and all four land
polygons from the reviewed cell. GDAL intersects the ordered GPX route
points with the polygons. A straight chord between two water points must
still intersect the recorded land feature.

The fixture keeps only geometry and feature IDs. To regenerate it from the
[NOAA cell download][bellingham-enc], verify the extracted cell SHA-256 is
`25441987fac337760d8de616d9cc32e638e8d15f6eca375c96be3d53ed495f9f`:

```sh
ogr2ogr -f GeoJSON -select LNAM -nln land -lco COORDINATE_PRECISION=7 \
  src/application/__tests__/fixtures/US5WA1KR-land.geojson \
  ENC_ROOT/US5WA1KR/US5WA1KR.000 LNDARE
```

### Anacortes offshore approach and full-track recheck

On 2026-12-24, both itinerary and GPX use **Anacortes (offshore approach)**
at 48.512° N, 122.593° W. The planning endpoint is east of the marked Cap
Sante Waterway entrance. The trip omits the marina transit. See the
[original three crossings and endpoint trial][anacortes-investigation].

The mesh rebuild changed the Anacortes harbour point, its spur and its 19
connecting edges. None of those lines intersects the previously crossed
breakwater or either ruined pier. The endpoint must occupy a water cell.
The rebuilt mesh SHA-256 is
`fe94b52f7b1934ed17c6ac0e3e2bc3e687df254f80904ca9363ab397714a0666`.

**Baseline on `a70411e`**. The harbour correction passed. The full route
failed the vessel-depth screen at chart datum. With the real route tables
and the benchmark vessel above, both GPX exports validate against the 1.1
schema. Each has the same 14 vertices in reverse order. The GPX measures
17.61 NM (UTM 10N), down from 18.60 NM. This is 10.7% above the planner's
15.90 NM. The published table distance and time estimates exclude any
adjustment for this difference.

#### Full-line chart screen

We checked the exported segments against the December 24 NOAA ENC catalog.
Seven 1:12,000 cells covered the route except for 3.58 km. US4WA1JJ covered
that gap at 1:45,000. We used chart coverage polygons (`M_COVR`) and loaded
the cell updates. No segment intersected a land area, shoreline construction,
obstruction, wreck, underwater rock, pontoon or pile in the screened cells
(`LNDARE`, `SLCONS`, `OBSTRN`, `WRECKS`, `UWTROC`, `PONTON`, `PILPNT`).

| Cells | Edition/update | Lowest depth-area bound on the screened segment, metres |
| --- | --- | ---: |
| US5SEARI (Anacortes endpoint) | 1/1 | 5.4 |
| US5SEARJ, US5SEASI | 1/0 | 0.0 |
| US5WA1IQ | 1/1 | 18.2 |
| US5WA1JQ | 1/0 | 18.2 |
| US5WA1JR | 1/0 | 5.4 |
| US5WA1KR (Bellingham endpoint) | 1/0 | 3.6 |
| US4WA1JJ (gap only) | 2/0 | -3.2 |

At chart datum, 6.08 km of track falls in areas whose **upper** depth bound
is below the benchmark's 7 ft (2.13 m) requirement. This includes **618 m
of charted drying area**. The earlier route also intersects these features.
These are chart-area bounds. Tide height at transit was not applied.

| Cell | Depth-area feature ID | Charted range, metres | Track in area, metres |
| --- | --- | ---: | ---: |
| US5SEARJ | `02260384B17ABCA6` | 0 to 1.8 | 1,502 |
| US5SEASI | `0226371E44D8BCA6` | 0 to 1.8 | 1,000 |
| US4WA1JJ | `0226E5EC9D01A2D0` | 0 to 1.8 | 2,965 |
| US4WA1JJ | `0226B95E1B62A2D0` | -3.2 to 0 | 618 |

### Anacortes to Bellingham depth recheck

On 2026-12-24 we replaced the two raster paths across the Padilla Bay flats
with one fixed line in `scripts/mesh/harbour.ts`. Bellingham and Squalicum
share a mesh node. Both edges need the same bends because the shortest-path
search can use either edge. The builder checks the exact endpoints before
using the line. It preserves the turns between Huckleberry Island Light 6
and Saddlebag Island Light 7, west of the flats, and east of the Bellingham
Bay anchorage. The other 1,664 mesh features stayed unchanged.

With the real route tables and the benchmark vessel, the serialized GPX
files validated against the 1.1 schema and had the same 15 points in reverse
order. Both measured **16.02 NM** in UTM zone 10N, down from 17.61 NM.
That is 0.8% above the published 15.90 NM. The planner still uses the
published figure for mileage and timing.

We checked every segment in both directions against the December 24
[NOAA ENC][noaa-enc] data with updates applied (GDAL 3.13.4). Six 1:12,000
cells cover the full line. Each row shows the lowest `DRVAL1` of the
intersected depth and dredged areas within the cell's chart coverage.

| Cell | Edition/update | Track (m) | Lowest lower bound (m) |
| --- | --- | ---: | ---: |
| US5SEARI | 1/1 | 1,612 | 5.4 |
| US5SEASI | 1/0 | 10,024 | 18.2 |
| US5WA1IQ | 1/1 | 8,435 | 18.2 |
| US5WA1JQ | 1/0 | 2,343 | 18.2 |
| US5WA1JR | 1/0 | 7,033 | 5.4 |
| US5WA1KR | 1/0 | 222 | 3.6 |

**Both directions passed the 7 ft (2.1336 m) chart-datum depth screen.**
The lowest area bound was 3.6 m at the Bellingham approach. There were
no gaps, drying areas or intersected depth areas below the threshold.
The original track also crossed two 1.8 to 3.6 m areas where the required
depth was uncertain. Those crossings are gone too.

The full lines avoided the seven hazard classes listed above, shallow
soundings, bridges, overhead cables and pipes, restricted areas and
anchorage polygons. The nearest charted lower bound below the threshold
was about 63 m away near Bellingham. This is a centerline check only.
It does not establish a safe lateral margin, account for tide, traffic,
currents or survey uncertainty, or cover either marina transit. Keep
production GPX disabled pending the other benchmarks and importer checks.

The rebuilt mesh SHA-256 is
`c9492cd2b0bcb79fd6b8a787858dfe004948059e07f0fd4776560ac6ef0907e9`.

#### Offline regression fixture

Run `npx vitest run src/application/__tests__/harbour-approaches.test.ts`.
It resolves both directions using the committed mesh and checks the exported
endpoints and continuous segments. It also checks every Anacortes-connected
line and verifies the original two crossing segments hit all three features.

The depth fixture requires continuous coverage along the exported
segments and both mesh edges. It also preserves the four original
violations as controls. The direct endpoint chord fails the coverage
test even though it avoids those four polygons.

To regenerate the fixture, extract the eight NOAA cells in the two tables
above into one `ENC_ROOT` directory. Use the [NOAA cell archive][anacortes-enc]
URL with each cell ID in place of US5SEARI. Keep the numbered updates
beside the base file. The generator checks SHA-256 digests before reading
the chart geometry. A new edition or update requires another review.
Run from the repository root with GDAL and Shapely 2 (tested with 2.2.0).

```sh
python3 scripts/mesh/anacortes-depths.py /path/to/ENC_ROOT
```

The generator clips charts to `M_COVR` coverage, removes exclusions and
uses the 1:45,000 cell only for the original gap controls. It unions
`DEPARE` and `DRGARE` polygons with lower bounds at least 2.1336 m,
subtracts unknown or shallower areas, and clips to fixed review windows.
The test runs offline with GDAL. Regeneration is independent of the mesh.

The shoreline-construction fixture is extracted from [US5SEARI][anacortes-enc]
with edition 1 and update 1 together. The SHA-256 digests of the base cell
and update, respectively, are:

```text
7571e6d4130074c00d9ad9f30b867279062b121455154753c6f547b38ff858ee
8901fa7aa3957621846a151bb67aa818913d3613699ccc8f2074b06f0cdb52f1
```

```sh
ogr2ogr -f GeoJSON -select LNAM,CATSLC,CONDTN,WATLEV -nln structures \
  -where "LNAM IN ('02260969EBC5BCA6','022679801260BCA6','02261883B686BCA6')" \
  -lco COORDINATE_PRECISION=7 \
  src/application/__tests__/fixtures/US5SEARI-structures.geojson \
  ENC_ROOT/US5SEARI/US5SEARI.000 SLCONS
```

[anacortes-enc]: https://www.charts.noaa.gov/ENCs/US5SEARI.zip
[anacortes-investigation]: https://github.com/ivanoats/salish-nav-planner/issues/53#issuecomment-8016994751
[approach]: images/bellingham-approach.png
[bellingham-enc]: https://www.charts.noaa.gov/ENCs/US5WA1KR.zip
[issue-53]: https://github.com/ivanoats/salish-nav-planner/issues/53
[topografix-xsd]: https://www.topografix.com/GPX/1/1/gpx.xsd
[vendored-copy]: ../src/application/__tests__/fixtures/gpx-1.1.xsd
[schema-mirror]: https://github.com/GIScience/osmgpxfilter/blob/master/resources/gpx-1.1.xsd
[opencpn-import-and-export-instructions]: https://opencpn.org/wiki/dokuwiki/doku.php?id=opencpn%3Amanual_basic%3Aroute_manager%3Anavigation_sharing
[noaa-enc]: https://nauticalcharts.noaa.gov/charts/noaa-enc.html
[noaa-regional-current-stations]: https://tidesandcurrents.noaa.gov/noaacurrents/stations?g=698
[chs-chart-3473]: https://charts.gc.ca/charts-cartes/charts-cartes-eng.asp?num=3473
[chs-active-pass-currents]: https://www.tides.gc.ca/en/stations/07527/currents

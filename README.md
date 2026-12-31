# salish-nav-planner

Multi-day trip-planning aid for cruising Puget Sound and the Salish Sea.
Pick a start, a first-night destination, and a trip length (1–7 days);
the planner chains the remaining days for you, picking each night's stop
to fit your preferred day length. **Not for navigation** — carry current
charts.

The distance, time underway, arrival and number of warnings show right
under the stops. Arrival uses your speed alone, without wind or current.
On a one-day trip, the arrows beside the stops swap start and destination.
The planner keeps your mast, your draft and the last five places you picked
in the browser's local storage. A shared link uses the boat in the link and
leaves the saved one alone until you type a new value.

Controls:

- **Days** (1–7) — how many days to plan.
- **Min / max hours per day** — the day-length window auto-picked stops
  must fit. Days are chosen closest to the middle of the window. Hours
  rather than miles because a cruising day is bounded by daylight, not
  distance.
- **Speed (kt)** — your boat's cruising speed, default 6. Reachable
  distance is hours × speed, so changing speed **replans the stops**,
  not just the times: a 3–8h day reaches 18–48 nm at 6 kt but 30–80 nm
  at 10 kt.
- **Round trip** — finish back where you started. Leave it off and you
  can optionally name an **End at** port to finish somewhere else
  (deliver the boat to Anacortes), or leave that blank to wander one-way
  with no return obligation.
- **Mast (ft)** — height above the water. Three feet is added for
  masthead gear, and hops under fixed spans that don't clear are removed
  from the graph, so the planner routes *around* them: at 45 ft Port
  Ludlow to Port Townsend runs 12.9 nm through the Port Townsend Canal,
  and at 60 ft it becomes 35.1 nm around Marrowstone Island. Opening
  bridges are a radio call and a wait, so they're reported rather than
  avoided, except a lift bridge that does not rise high enough. See
  [Bridges and air draft](#bridges-and-air-draft).
- **Draft (ft)** — depth of the keel, default 6. Two feet is added for
  water under it. In US waters the track takes a deeper way where there is
  one close by, and each leg says where NOAA's charts show less than the
  boat needs at low tide. Water that is too shallow throughout is left out,
  except within half a mile of a harbour. See
  [ADR 0016](docs/adr/0016-route-for-a-draft.md).
- **Cross shipping lanes at right angles** — redraws each track to stay
  beside the charted traffic lanes until it has to cross, then cross on one
  heading square to the traffic. Off by default. It changes the drawn line,
  pass timing and GPX file, but not the stops, distances or underway times.
  See [Shipping lanes](#shipping-lanes).
- **Start date** and **Depart** — when the trip begins and what time you
  get underway each day. Together they turn the plan from a sequence of
  hops into dated, clock-timed days, which is what makes a weather
  forecast and a slack-water table mean anything.
- **Let the forecast shape the plan** — when on, wind is a ranking term
  alongside day length and return shape, so a day that means a long beat
  into a blow loses out to a shorter or more sheltered one. Turn it off
  to see the forecast without letting it move your stops. It disables
  itself past the ~16-day forecast horizon, where planning falls back to
  distance alone.
- Each day after the first can be re-rolled (**Next** cycles through the
  other candidates) or pinned to a specific stop; pinning a day resets
  the auto-picked days after it, since they were chosen relative to a
  different upstream stop. A pinned stop outside your day-length window
  is honored but flagged.
- **Share** opens the device's share sheet where available. **Copy link**
  puts the same compact, self-contained trip URL on the clipboard.
  The URL includes the planner settings, the resolved stop sequence, and which
  days you explicitly pinned, so the recipient sees the same itinerary even
  if live weather or destination rankings have changed. Existing version 1
  links still open. Unsupported or malformed links show a warning.

Each planned day shows the day's wind (direction, sustained and gust
speed, Beaufort force, and your point of sail on that heading), plus
every tidal pass on the route with your **estimated arrival time**, the
predicted current at that moment, and the next slack — so a pass reads
as an appointment rather than a distance.

Routing data is scraped from [nwcruising.net](https://www.nwcruising.net)'s
~220 harbor/marina/point pages, each listing distances, times, and
"via" passage notes to other locations. See [Data](#data) below for how
that's licensed and why the scraped output isn't committed to this repo.

See the [planner roadmap](docs/roadmap.md) for upcoming work and the
[architecture decision log](docs/adr/README.md) for design decisions.

## Stack

- **Next.js** App Router + React + TypeScript strict
- **PandaCSS** + **Verdant** preset + **Ark UI** primitives
- **MapLibre GL** + **pmtiles** protocol for the map — matches the
  chart-tile pipeline in the sibling
  [`bc-charts-pm`](../bc-charts-pm) repo
- **Vitest** for unit tests
- Hexagonal-ish layering: `src/domain` (pure types/logic) →
  `src/application` (routing graph, trip planner, ports) →
  `src/adapters` (fs-backed repository, Next server glue) →
  `src/components` (UI)

### MapLibre worker

`scripts/copy-maplibre-worker.mjs` stages maplibre-gl's web worker into
`public/maplibre/` (run automatically on install, dev, and build).
maplibre otherwise computes its worker URL at runtime from
`import.meta.url`, which under Turbopack resolves to a chunk path that's
never emitted — the worker 404s and **every GeoJSON layer silently fails
to draw** while raster tiles and markers still render. `map.tsx` calls
`setWorkerUrl()` to point at the staged copy. If vector layers ever stop
rendering, check that copy is present and matches the installed
maplibre-gl version (`public/maplibre/VERSION`).

## Getting started

```sh
npm install
npm run scrape   # crawl nwcruising.net -> public/data/*.json (one-shot, ~2 min)
npm run dev      # http://localhost:3000
```

Run `npm run scrape` before `npm run dev` or `npm run build` to populate the
planner. The app requires route data by default. CI can opt into an
empty dataset for its build and supplies fixture data at test time.

## Deployment

[`netlify.toml`](netlify.toml) configures Netlify to use Node.js 24, run the
standard npm build, and deploy Next.js through Netlify's automatically managed
OpenNext adapter.

### Getting route data into a deploy

`edges.json` and `locations.geojson` are gitignored, so a Git-based build
checks out a repo with no routes in it. The home page reads route data
and the shared trip URL at request time. The build fetches the data
before compiling the app so the deployment can serve routes.

`npm run build` therefore runs `npm run dataset` first
([`scripts/fetch-dataset.mjs`](scripts/fetch-dataset.mjs)), which pulls both
files from wherever you host them:

The files live in a **private Cloudflare R2 bucket**, read over R2's
S3-compatible API with a SigV4-signed request:

| Variable | Required | Purpose |
| --- | --- | --- |
| `R2_ACCOUNT_ID` | for deploys | Cloudflare account ID (the subdomain of the R2 S3 endpoint) |
| `R2_BUCKET` | for deploys | Bucket name, e.g. `salish-nav-planner` |
| `R2_ACCESS_KEY_ID` | for deploys | R2 API token, **Object Read only**, scoped to that bucket |
| `R2_SECRET_ACCESS_KEY` | for deploys | Secret half of the same token |
| `ALLOW_EMPTY_DATASET` | CI only | Set to `1` to permit a build with no route data |

Any plain HTTPS store works too, as a fallback: set `DATASET_BASE_URL`
(plus `DATASET_AUTH_TOKEN` for a bearer header) instead of the R2 group.

On Netlify, mark **only** `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY` as
secret. Netlify's secret scanning fails any build whose output contains the
value of a variable marked secret, and `R2_BUCKET` is `salish-nav-planner` —
which is also the site name and the npm package name, so it appears in
`package.json` and throughout the build. Marking it secret fails every
deploy. It isn't a credential anyway: the bucket is private, and access is
controlled by the key and secret, not by the name being hard to guess. The
same goes for `R2_ACCOUNT_ID`, which appears in the endpoint hostname.

Note also that `netlify build` run locally cannot read secret values back
out of the API — it substitutes a 20-character mask — so a local run of it
will fail signature checks even when the real deploy is fine. Debug against
a real deploy, or against `.env`.

Configure neither and the script does nothing, which is what a local
checkout wants — `npm run scrape` has already put the real files there. For
local testing against R2, put the four variables in a gitignored `.env`;
the script loads it automatically.

**The bucket must stay private.** Enabling its public `r2.dev` URL would
publish nwcruising.net's tables to anyone who finds the address, which is
exactly what keeping them out of this repo avoids. Read-only, bucket-scoped
credentials keep the blast radius small if one leaks. For the same reason,
do **not** add `npm run scrape` to the hosted build: that crawls their site
on every deploy, which is a different thing from an occasional local
refresh.

Refresh the hosted copy after a re-scrape with:

```sh
wrangler r2 object put salish-nav-planner/edges.json \
  --file=public/data/edges.json --content-type=application/json --remote
wrangler r2 object put salish-nav-planner/locations.geojson \
  --file=public/data/locations.geojson --content-type=application/geo+json --remote
```

A missing dataset now **fails the build** rather than shipping an empty
planner. CI is the one exception — it has no scrape and only needs to know
the app compiles, so its build step sets `ALLOW_EMPTY_DATASET=1`.

`NEXT_PUBLIC_CHART_PMTILES_URL` is optional and must remain unset on a public
deployment unless the chart archive's licence permits public hosting.

## Commands

```sh
npm run dev         # stage maplibre worker + panda codegen + next dev
npm run build       # maplibre worker + fetch dataset + panda codegen + next build
npm run typecheck   # panda codegen + tsc --noEmit
npm run test         # vitest run
npm run test:coverage # vitest run --coverage
npm run test:watch  # vitest watch mode
npm run test:e2e     # playwright, against a production build (see below)
npm run lint         # eslint
npm run scrape       # re-run the nwcruising.net crawler
npm run dataset      # fetch hosted route data (needs the R2_* vars)
npm run build:passes # rebuild public/data/passes.json from NOAA + CHS
npm run mesh:coastline # cache the OSM shoreline the mesh is traced from
npm run mesh         # rebuild public/data/salish-mesh.json
npm run mesh:bridges # redraw only the waters where bridges decide the way (then run mesh:depths)
npm run mesh:open-water # redo only its straight lines across open water (then run mesh:depths)
npm run mesh:depths  # redo only its charted depths and deeper ways
python3 scripts/mesh/traffic-lanes.py CELLS # rebuild public/data/traffic-lanes.json
```

The unit suite uses `xmllint` for GPX schema validation and GDAL with SQLite
spatial functions for chart intersection tests. Both checks run offline. On
Ubuntu, install `libxml2-utils` and `gdal-bin`. See the
[GPX verification record](docs/gpx-route-verification.md) for review mode and
release criteria.

When updating Panda CSS, keep `@pandacss/dev` and `@pandacss/preset-base`
on the same version. Panda CSS 2 does not install the base preset for us,
but `panda.config.ts` still loads it alongside the Verdant preset.

### End-to-end tests

`npm run test:e2e` builds the app, starts it on port 3100 and runs the
Playwright specs in `e2e/` against it (first time:
`npm run test:e2e:install`). Two runtime switches keep it
self-contained:

- `SCRAPED_DATA_DIR=e2e/fixtures/dataset` reads `edges.json` and
  `locations.geojson` from a small synthetic dataset: ten real
  harbours, with distances worked out from their positions rather than
  taken from the scrape. The one exception is set by hand: Port Ludlow
  to Port Townsend is 13 nm through the Port Townsend Canal or 20 nm
  the long way, so the mast-height tests have a fixed span to route
  around. A local scrape in `public/data/` is never read or
  overwritten.
- `SYNTHETIC_CONDITIONS=1` answers `/api/wind` and `/api/currents` from
  deterministic offline providers instead of Open-Meteo, NOAA and CHS.

The browser tests use a local Seamap style and stub OpenStreetMap tiles.
Neither basemap needs a live connection. If a server is already up on
port 3100 locally, the suite reuses it.

## Weather and tides

Two live sources, both free and keyless, both proxied through
`src/app/api/` route handlers so the upstream responses are cached once
for everyone rather than once per visitor:

- **Wind** — [Open-Meteo](https://open-meteo.com), fetched for the
  ~16 marine zones in `public/data/wind-zones.json` rather than per
  stop. A synoptic wind over the Salish Sea is coherent across tens of
  miles and the model's grid is coarser than the gap between
  neighbouring harbours, so per-harbour forecasts would be slower and
  falsely precise. Zones also mean the forecast depends only on the
  *dates*, not on the plan — which is what lets it feed back into route
  ranking without the plan and the weather waiting on each other.
- **Currents** — NOAA
  [Tides & Currents](https://tidesandcurrents.noaa.gov) for US passes,
  and the Canadian Hydrographic Service's
  [IWLS](https://api-iwls.dfo-mpo.gc.ca) for Canadian ones. The border
  is a fact about data publishers, not about the water: Active Pass,
  Dodd Narrows, Porlier, Gabriola and Seymour Narrows simply aren't in
  NOAA's tables, and they're the passes that most reward getting right.
  `src/adapters/outbound/regional-current-predictions.ts` routes each
  pass to its agency.

The planner normally estimates current between published slacks and
maxima with a half-cosine. For [Deception Pass](docs/gpx-route-verification.md#cornet-bay-to-port-townsend-via-deception-pass)
and Swinomish Channel it uses six-minute NOAA predictions from PUG1701
bin 33 and PUG1628 bin 13 respectively, retaining published slack times.
At Deception Pass it warns above 2 kt in either direction, even
when the current follows the boat. Plan for slack water.

Currents are astronomical and predictable years ahead; wind is not.
Anything past the forecast horizon gets no wind at all, and both the
planner and the UI say so rather than assuming calm.

Each plotted route also links to the regional surface-current forecast
in [NANOOS Boaters](https://nvs.nanoos.org/Boaters). Open **Layers → Forecast
Arrows → Currents (Surface)** and check the map time. If no overlay appears,
use **Select Closest Data Point** and check its timestamp. See
[ADR 0003](docs/adr/0003-nanoos-surface-current-context.md) for the source
assessment and how it fits with pass timing.

## Bridges and air draft

`public/data/obstructions.json` is a hand-curated list of spans with
their clearance and whether they open. Each hop in the routing graph is
annotated once, at load, with the bridges it goes under, so changing the
mast height re-filters the graph rather than re-measuring it (13 ms for
all 4,104 hops).

Working out *which* bridges a hop passes under is the hard part, because
the source data is point-to-point distances with no route geometry. Two
signals are combined:

1. **The route table naming it.** nwcruising.net lists "Port Townsend
   Canal" as a via note on 39 hops. That's as direct as this dataset
   gets, and it's trusted outright.
2. **Geometry, checked against the mileage.** Proximity to the drawn
   track alone gives false positives — the straight line from Everett to
   Port Angeles sweeps right past the Port Townsend Canal while actually
   rounding Point Wilson miles away. So a bridge only counts if the
   published distance *agrees* it's on the way: passing through costs at
   least the two great-circle legs either side of it, which bounds the
   ratio from below, and a hop far longer than that went round instead.
   Port Ludlow to Port Townsend sits at 1.11 and is a real canal
   transit; Port Hadlock to Port Townsend at 0.85 runs up the bay, and
   Port Townsend to Poulsbo at 1.62 takes the long way via Agate Passage.

Both signals are replaced by better evidence once the water network has
loaded: the bridges listed for a leg are then the ones its track passes. If
the only water route goes under a fixed span too low for the mast, the
planner drops that hop and plans again. A mast over 176 ft therefore has no
route into Puget Sound south of the Tacoma Narrows. See
[ADR 0011](docs/adr/0011-search-for-leg-tracks.md). **Verify
clearances against current charts before you rely on one**; these are
nominal figures at mean high water, and the app is a planning aid.

## Data

`scripts/scrape-nwcruising.ts` crawls nwcruising.net's site index and
every `nm_folders/` (US) / `ca-nm_folders/` (CA) location page:

- **Locations** — each page's own DMS coordinate header (its only
  source of lat/lon).
- **Edges** — each page's distance table: nautical miles, time, "via"
  passage notes, and a route-detail link, per destination.

Coverage isn't complete or perfectly clean — the site itself is a set
of ~220 hand-authored HTML pages with inconsistent naming (a page's
index title and its own self-referenced name sometimes differ) and a
few non-point pages (e.g. an "island circumnavigation" mileage table)
mixed into the same alphabetical index as real harbors. The scraper
works around the naming inconsistencies with a two-pass name resolution
(see the file's header comment) and drops anything without real
coordinates. Where the site doesn't have a direct point-to-point entry,
`src/application/route-graph.ts` finds a path through intermediate
hub locations (Dijkstra by nautical miles).

The distance tables give point-to-point mileage and named passages. The
planner resolves each leg to a track from `public/data/salish-mesh.json`
when a mesh path agrees with its known spans, passages and mileage. The map
and pass timing use that same track. A leg uses the curated waypoint line
while the mesh loads or if it cannot serve the leg consistently. The
map shows those legs as dashed, and the route summary labels them
approximate. See [ADR 0004](docs/adr/0004-consistent-route-tracks.md) and
[ADR 0011](docs/adr/0011-search-for-leg-tracks.md).

**Licensing**: robots.txt permits crawling `nm_folders/`, `ca-nm_folders/`,
and `routes*/`, but no redistribution permission has been sought from
nwcruising.net, and the site carries its own "not to be used for
navigation" / non-CHS-endorsement disclaimers on every page. Scraped
output (`public/data/*.geojson`, `public/data/edges.json`, and the raw
HTML cache in `data/raw/`) is gitignored — regenerate it locally with
`npm run scrape` rather than expecting it in a fresh checkout.
`public/data/waypoints.json` (hand-authored, not scraped) is the one
scraper-adjacent data file that is committed.
The committed mesh holds no published distances, but it does carry the
harbour names and positions, and it traces the pairs the tables list.

`public/data/passes.json` and `public/data/wind-zones.json` are also
committed, on the same reasoning that keeps the scrape out. The zones are
hand-authored outright. The passes start from a hand-written list in
`scripts/build-passes.ts` — which channels actually run hard enough to
plan around, since plenty are named on a chart without carrying much
current — and `npm run build:passes` fills in the mechanical part from
the agencies: which depth bin to read, which way the flood sets, and how
hard each pass runs at springs. That output is US and Canadian
government open data (NOAA's is public domain, CHS's under the Open
Government Licence – Canada), so unlike the scrape it's ours to
redistribute. Re-run the script when you add a pass; there's no need to
run it to get a working checkout. `public/data/obstructions.json` is
hand-authored and committed for the same reason.

### Bad coordinates upstream

A few nwcruising.net pages carry coordinate headers that are simply
wrong, and a wrong position is worse than a missing one: it drags the
map line across the chart and puts the stop in the wrong weather zone.
Three were found by checking every edge's straight-line distance against
its published mileage — the great circle can never be longer than the
distance by water, so a big excess means an endpoint is misplaced:

- **Wollochet Bay** reads `123° 122' 33.85" W`. Minutes can't exceed 59,
  and the stray value silently became two extra degrees, putting the
  harbour ~100 nm out in the Pacific.
- **Mud Bay, Lopez Island** reads `47° 27' N` — that's Mud Bay in Eld
  Inlet near Olympia, about 70 nm from the Lopez bay the page is about.
- **Sandy Hook, Cultus Bay** reads a position out in mid-Sound off
  Kingston rather than on south Whidbey.

`parseDms` now rejects out-of-range minutes and seconds rather than
folding them into degrees, and the corrections live in
`public/data/location-fixes.json` — committed, each with the evidence
for it, and applied by `loadDataset`. They're kept there rather than
edited into the scraper's output, which the next crawl would overwrite.

The same check flags a handful of edges whose *published distance* looks
impossible — Bremerton to Desolation Sound is listed at 128.1 nm against
a 173.9 nm straight line, which no boat can do. Those are a different
class of error (a bad table row rather than a bad position) and are
currently left in the graph, where they act as shortcuts the planner will
happily take. Filtering edges whose published distance falls below the
great-circle distance between their endpoints would fix it; it isn't done
yet because the same check would drop legitimate edges wherever a
coordinate is still wrong.

## Shipping lanes

`public/data/traffic-lanes.json` holds the traffic separation schemes from
NOAA's electronic charts: the lanes and separation zones with their
direction of flow, lines 0.1 nm outside them, and crossings square to the
traffic every quarter mile. NOAA's charts are public domain, so the file is
committed. The app fetches it only when the skipper asks for right-angle
crossings, and joins it to the navigation mesh in the browser.

It covers the schemes from the ocean entrance to Tacoma and north to
49.08° N. It leaves out two-way routes such as Rosario and Haro Straits, and
the First Narrows scheme at Vancouver. A track may cross those, and
precautionary areas, on any heading. A leg with no fitting right-angle
crossing keeps its usual track and says so. See
[ADR 0013](docs/adr/0013-cross-lanes-at-right-angles.md).

## Navigation mesh

`public/data/salish-mesh.json` is a connected GeoJSON network of the
navigable water between the 220 harbours: deep-water corridors, the
tidal passes along them, and an entrance spur from every harbour out to
the nearest corridor. It is committed, and `npm run mesh` rebuilds it.

These kinds of feature, all in one `FeatureCollection`:

- **`kind: "corridor"`** — a `LineString` for a named waterway, with a
  `corridorClass` of `trunk` (a shipping-scale channel), `secondary` (an
  inlet or island channel), or `pass` (a tidal gate you time rather than
  simply steer through). Carries the `passIds` and `obstructionIds` that
  fall along it, the `wind-zones.json` `zone` it mostly sits in, its
  length in nautical miles, and a short pilotage note.
- **`kind: "spur"`** — a `LineString` from a corridor to one harbour,
  tagged with that harbour's `slug` and the `corridorId` it hangs off.
  `harbourLegMetres` is the final straight run from the last cell the
  search could prove was water to the harbour's published position.
  Usually a few metres. For Pleasant Harbor, Wollochet Bay and Ballet Bay
  it is 0.6–0.9 km, because the published position is inland of its own
  shoreline.
  That last leg is drawn, not traced — treat it as a pointer at the
  harbour rather than as water.
- **`kind: "edge"`** — a `LineString` for one leg nwcruising.net
  publishes a direct distance for, up to 25 nm, tagged `from`, `to`
  and the traced `lengthNm`. The published distance stays out of this
  committed file. These legs are what make the mesh
  a network rather than a tree: the named corridors describe the water a
  navigator would name, but only the tables say which harbours are a
  morning apart.
- **`kind: "open-water"`** — straight `LineString`s across wide, deep
  water, marked `shortcut: true`. A route takes them if they save at least
  half a mile and 3%, or if nothing else fits. See
  [ADR 0015](docs/adr/0015-straight-lines-across-open-water.md).
- **`kind: "harbour"` / `kind: "pass"`** — `Point`s for the harbours and
  for every entry in `passes.json`, so the file stands on its own.

Corridors are split at every junction, so a spur's first coordinate and
a branch's first coordinate are the *same* vertex as the point on the
corridor they join. Treating shared coordinates as graph nodes is enough
to walk the whole network.

### How it is built

Most geometry comes from the shoreline raster. `scripts/mesh/skeleton-*.ts`
declares the skeleton — which waterways exist, what class each one is,
what it branches from, and a handful of control points that put it in
the right body of water. `scripts/build-mesh.ts` does the rest:

1. `npm run mesh:coastline` caches OpenStreetMap `natural=coastline`
   ways for the whole region into `data/coastline/` (gitignored, ODbL,
   ~90 Overpass tiles and slow — a one-off).
2. The shoreline is rasterised as a barrier at 80 m and flood-filled
   from the open Pacific. Whatever the flood reaches is water connected
   to the sea. A few named patches reopen channels narrower than a cell
   (the lock chambers, the Fremont and Montlake cuts, Malibu Rapids,
   Dodd Narrows),
   and Lake Washington is filled separately from its own polygon since
   it carries no coastline at all.
3. Bays whose entrance is narrower than a cell — Gorge Harbour, Von
   Donop, Princess Louisa behind Malibu Rapids — are never reached by
   that flood, so each is filled separately, seeded from the
   coastline's own orientation (OSM draws land on the left, water on
   the right) and capped. A seed can cross a narrow inlet and land on
   an island, so the whole coastline around a basin votes, and it
   opens only when more of it says sea than land. It is then joined
   to the sea across the two or three cells its entrance was lost in.
   A final pass discards any water that is still unreachable, because
   water a boat cannot get to is worse than none: a control point
   snaps into it and the search then has nowhere to go.
4. Published legs up to 25 nm connect nearby harbours. The Anacortes
   leg to Bellingham or Squalicum uses the same fixed, chart-reviewed
   bends in either direction. See the [depth checks](docs/gpx-route-verification.md#anacortes-to-bellingham-depth-recheck).
   La Conner to Oak Harbor also uses fixed bends and an explicit Rainbow
   Bridge crossing. The [south entrance depth check](docs/gpx-route-verification.md#south-entrance-survey)
   passed for the March 2026 survey. Check for shoaling before transit.
   Swinomish Channel itself is too narrow for the raster, so
   its line comes from the charts, and every route through it shares those
   points. See [ADR 0009](docs/adr/0009-swinomish-channel-from-charts.md).
   The [La Conner crossings to Port Angeles and Victoria](docs/gpx-route-verification.md#la-conner-to-port-angeles-and-victoria)
   use fixed edges beyond the 25 NM tracing limit. Canadian chart review
   remains open. Recheck fixed lines if an endpoint moves.
5. An A\* search traces between consecutive control points, weighted to
   stay mid-channel where there is room and to relax where there isn't —
   which is how a narrow pass ends up drawn down its middle instead of
   against one shore.
6. Each traced track is pulled straight against the water itself: a leg
   is only accepted if every point along it is wet, and the allowance
   for straightening shrinks with the channel, so a dredged cut keeps
   its shape while open water gets a course to steer.
7. Every line is then tested against the shoreline itself. A stretch that
   crosses it is traced again on a 10 m grid, which is how an entrance
   narrower than a cell gets its real shape (`scripts/mesh/refine.ts`).

In Canadian waters the search also pays extra to cross cells that CHS NONNA
depth grids show as shallow, so lines go round shoals where there is a deeper
way. The grids are not in the repository, and the build stops without them.
See [ADR 0010](docs/adr/0010-canadian-depth-screen.md#building-with-the-depths).
Contains information licensed under the
[Open Government Licence – Canada](https://open.canada.ca/en/open-government-licence-canada).

US waters work the same way, with a committed list of the cells that NOAA
charts at under 1.8 m. Stretches that still cross them are traced again at
10 m. See [ADR 0012](docs/adr/0012-us-depths-from-noaa-charts.md).

Next, `scripts/mesh/add-open-water.ts` adds the straight lines across open
water. It keeps to water charted deeper than 9.1 m on NOAA's charts, or
20 m on the Canadian grids.

Last, `scripts/mesh/add-depths.ts` writes NOAA's charted depths onto the
lines in US waters, and adds deeper ways beside their shallow stretches. See
[ADR 0016](docs/adr/0016-route-for-a-draft.md).

Three checks run on every build and are the reason to trust the output.
A set of points well inland must come out dry, which catches a hole in
the shoreline barrier — usually a coastline tile that never downloaded,
and otherwise a run that succeeds at everything except being true. No
emitted line should cross the shoreline; those that do are listed as
warnings, because the lakes, the Duwamish and some published positions lie
behind it. And the whole mesh must come out as one
connected component. Anything else lands in
`scripts/mesh/.build-warnings.txt`.

There is a fourth check, and it is the one that caught the real fault.
`node scripts/mesh/check-distances.mjs [ratio]` walks the mesh between
every harbour pair the tables publish a distance for and reports the
legs that come out far longer. Nothing in the build can tell you the
network is the wrong *shape* — every line wet, every piece joined, and
Port Ludlow still reachable only by running up Admiralty Inlet, through
the Port Townsend Canal and back down. 4,076 published legs say
otherwise, and they are independent of anything the build believes. It
also sets aside 28 rows whose published figure is shorter than a
straight line between the two harbours, which are bad table rows rather
than mesh faults.

The current build traces 215 corridors, 969 published legs and spurs for all
220 harbours, and comes out as a single connected network of 9,364 vertices.
An independent check finds 18 lines over land, all in US waters; see the
[route review](docs/canadian-route-review.md#what-remains). Against the tables:

| Mesh longer than published by | Legs |
| --- | --- |
| more than 10% | 1,214 |
| more than 25% | 207 |
| more than 50% | 32 |
| more than 100% | 9 |

Some overhead is expected and wanted — a corridor runs down the middle
of the channel, and a distance table gives the rhumb line. The tail
beyond 50% is where the network is still too sparse to be believed.

Two small tools help when a corridor comes out wrong.
`node scripts/mesh/probe.mjs lat 47.55 -123.2 -122.7` prints where the
shoreline crosses that line of latitude, which is how you place a
control point mid-channel from the data instead of from memory.
`node scripts/mesh/clip-region.mjs <minLon> <minLat> <maxLon> <maxLat>
out.geojson` cuts one area out of the mesh as a file small enough to
drop into [geojson.io](https://geojson.io) — Import, or paste it into
the JSON panel — which is the quickest way to check a stretch of coast
against a real basemap. (geojson.io no longer loads data from a URL, so
it has to be the file.)

### What it is not

Not a chart, and not a route to steer. The shoreline behind it is
OpenStreetMap's mean-high-water coastline, so the mesh knows where the
water is and little about how deep it is. Lines avoid charted shallows where
there is a way round, and cross them where there is not. The depths on US
lines are chart bands such as 6 to 12 ft, not soundings, and Canadian lines
have none. There are no aids to navigation and no seasonal closures.
Corridors follow the
middle of navigable water because that is usually the safe place to be,
not because anything has verified that it is. The tidal passes are the
sharpest example — the line through Dodd Narrows is geometrically fine
and still a bad idea at any state of tide but slack.

## Basemaps

The planner opens on **Seamap (nautical)** and requests the
[Open Waters style](https://tiles.openwaters.io/seamap/style.json)
and its providers’ tiles. If the style request fails, times out after
12 seconds or MapLibre rejects the style, the planner switches to
OpenStreetMap. A partial data failure shows a warning on Seamap.

Use the **Basemap** menu to switch to OpenStreetMap or retry Seamap.
Switching keeps the current view, route and stops. Reloading the page
starts on Seamap again.

Seamap is for visual context only. Depths are approximate and seamarks
can be incomplete. The planner does not use these tiles to route, verify
clearance or enable GPX downloads. Consult current official charts.

[© Open Waters: Seamap](https://openwaters.io/charts/seamap/) seamark
tiles use the [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)
and credit [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright).
MapLibre displays the style's other source credits. See the
[Open Waters terms](https://openwaters.io/terms/) for hosted service
limits and commercial use.

## Optional local chart overlay

Either basemap supports the local overlay. If you've built
the CHS chart layer in the sibling `bc-charts-pm` repo (licensed, not
redistributable — see that repo's README), you can overlay it locally
by pointing `NEXT_PUBLIC_CHART_PMTILES_URL` at wherever
`bc-charts-pm.pmtiles` is being served, e.g.:

```sh
# in bc-charts-pm/
make serve   # serves data/tiles/bc-charts-pm.pmtiles at :8080

# in salish-nav-planner/
NEXT_PUBLIC_CHART_PMTILES_URL="http://localhost:8080/../data/tiles/bc-charts-pm.pmtiles" npm run dev
```

Never bake this into a public deploy — the underlying CHS ENC data is
licensed to the registrant only.

## npm packages

The code that draws a line on the water lives in
[`packages/water-routing`](packages/water-routing/README.md). It knows
nothing about single harbours or the route tables, so it works with any
network of water. The planner imports its source directly, so a change
there shows up in the app at once.

[`packages/salish-water-data`](packages/salish-water-data/README.md) holds
the network, bridges, passes and shipping lanes from `public/data/` as a
separate package, under the ODbL. See
[ADR 0014](docs/adr/0014-routing-packages.md).

```bash
npm run test:packages # pack both, install them in an empty project, and find a route
```

To release the engine, raise the version in its `package.json` and in the
root `package.json`, add it to
[its changelog](packages/water-routing/CHANGELOG.md), run `npm install`, then
run `npm publish --workspace packages/water-routing`. The data package is marked
`private`, so npm refuses to publish it. Its README says why.

## License

The code is released under the [MIT License](LICENSE). Third-party route
data, charts and map tiles keep their own terms, and so does the data
package. See [Data](#data),
[Basemaps](#basemaps) and
[Optional local chart overlay](#optional-local-chart-overlay).

# 0014. Split the routing engine and its map data into npm packages

Status: Accepted for development

## Context

The code that finds a track through the water does not depend on React,
Next.js or the file system, but it was tied to the planner in three ways. It
named single harbours, it needed a published mileage for every leg, and it
took the planner's own harbour records.

The network's lines are traced from OpenStreetMap's shoreline, so the data
most likely has to stay under the ODbL. The code contains none of it.

## Decision

Keep two npm workspaces in this repository.

- `@ivanoats/water-routing` is the engine, under MIT. It takes plain
  coordinates. A mileage, the spans to expect and any extra rule are optional.
- `@ivanoats/salish-water-data` is the data, under the ODbL. Its build copies
  the files from `public/data/`, so there is one source for each. It leaves
  out nwcruising.net's mileages. It stays `private`, so that npm refuses to
  publish it, until it is settled that lines and penalties derived from
  Canadian Hydrographic Service depths may go there.

The planner keeps everything that names a place. `leg-request.ts` turns a leg
of the route tables into a request for the engine, including the rules for La
Conner and the Ship Canal. Illahee and Malibu stay in
`resolve-route-track.ts`.

The app and its tests resolve the engine to its TypeScript source, so no build
step comes first. `npm run test:packages` checks what npm would publish.

The network builder stays a repository script, because it reads chart files
that cannot be shipped.

## Consequences

- Without a mileage the engine takes the shortest track that fits, and goes as
  far round a low bridge as it must.
- The engine now also refuses a track under a fixed span that is too low when
  the caller listed that span as expected. The planner's graph already drops
  such legs, so its plans do not change.
- The `usLines` field and the `"US"` region remain in the engine. They are the
  only trace of this region left in it.

The change was compared with the code before it on 8,676 generated plans. They
covered all 970 harbour pairs in the network in both directions, random pairs,
passages and mileages, four mast heights, and trips with and without square lane
crossings. Every plan was identical.

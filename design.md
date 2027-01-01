# Salish Sea Nav Planner design

## Structure

The planner at `/` opens on the trip and the map. Start and destination
come first, with the distance, time underway, arrival and warning count
right under them. Keep the schedule, boat, daily range and itinerary in the
same panel so a change can be compared with the map. On phones, show the
map above the form and use normal page scrolling.

The guide at `/about` opens on a photo of a Washington State ferry in fog.
The planner’s name sits in the fog behind the ferry’s masts and replaces the
small name in the masthead. On wide screens the introduction sits on the open
water below the ferry. On smaller screens it follows the photo.

The guide explains the planning process, the map key and the
sources behind the itinerary. Keep the planning warning in the shared
footer and on paper.

## Type and color

Use Verdant’s system sans and semantic tokens from the Panda preset.
Use tabular numerals for trip values. Keep the masthead dark in both
themes. Page headings use the same family as the controls.

The large name on `/about` is an outline of Encode Sans Expanded in small
capitals. Don’t use that style elsewhere. The main button there uses the
green of the ferry’s trim. The photo keeps its colors in both themes.

The map has its own fixed palette for contrast over the basemap.
Use the same paths and colors for the key and the map. A number groups
nearby locations. A pin identifies a planning stop. Reserve anchors for
names that explicitly identify a marina or anchorage. Keep approach
names intact in popups and itineraries.

## Controls

Give each field a visible label and a keyboard focus ring. Keep a
searchable alternative to map selection. Use a 44px target where space
permits and respect the system’s reduced motion setting.

## Exports

- `panda.config.ts` loads Verdant tokens and control recipes.
- `src/app/tokens.css` defines the shell, map and print tokens.
- `src/app/globals.css` defines shared layout and responsive rules.
- `scripts/hero/build.py` makes the About photo and the ferry cutout.
- `scripts/hero/name.py` makes the outline of the large name.
- `src/components/map/location-symbols.ts` holds the shared icon paths.

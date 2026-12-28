import { test as base, type BrowserContext, type Page } from "@playwright/test";

export { expect } from "@playwright/test";

export const styleUrl = "https://tiles.openwaters.io/seamap/style.json";
// A local stand-in for a hosted style with its own camera, layers and credits.
export const style = {
  version: 8,
  center: [10, 56],
  zoom: 13,
  sources: {
    seamap: {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
      attribution: "© OpenStreetMap contributors · Test provider",
    },
  },
  layers: [
    { id: "water", type: "background", paint: { "background-color": "#badcee" } },
    { id: "seamarks", type: "circle", source: "seamap" },
  ],
};

/** 1×1 transparent PNG, served in place of every basemap tile. */
const BLANK_TILE = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64"
);

export const stubBasemapTiles = async (context: BrowserContext) => {
  await context.route(styleUrl, (route) => route.fulfill({ json: style }));
  await context.route("https://tile.openstreetmap.org/**", (route) =>
    route.fulfill({ contentType: "image/png", body: BLANK_TILE })
  );
};

interface PlannerFixtures {
  /** Console errors and uncaught exceptions seen so far on `page`. */
  readonly pageErrors: string[];
}

/**
 * Every test gets a page that never reaches either provider. Map requests are
 * answered locally, which keeps runs off a volunteer-run tile server and
 * independent of the network — and a running list of anything the page
 * reported as an error.
 */
export const test = base.extend<PlannerFixtures>({
  // Automatic, so a test that never reads the errors still gets the tile
  // stub. Both live on the context rather than the page, so a second tab a
  // test opens is stubbed and watched too.
  pageErrors: [
    async ({ context, page }, provide) => {
      const errors: string[] = [];
      const watch = (tab: Page) => {
        tab.on("console", (message) => {
          if (message.type() === "error") errors.push(message.text());
        });
        tab.on("pageerror", (error) => errors.push(error.message));
      };
      await stubBasemapTiles(context);
      watch(page);
      context.on("page", watch);
      await provide(errors);
    },
    { auto: true },
  ],
});

/** Picks a location in one of the planner's comboboxes by typing part of its name. */
export const pickLocation = async (page: Page, field: string | RegExp, name: string) => {
  await page.getByRole("combobox", { name: field }).fill(name.slice(0, 4));
  await page.getByRole("option", { name, exact: true }).click();
};

/** One entry per planned day in the itinerary, in order. */
export const dayItems = (page: Page) =>
  page.getByRole("listitem").filter({ hasText: /^Day \d+ ·/ });

/** The planned-route features MapLibre is currently drawing. */
export const drawnRoute = (page: Page) =>
  page.evaluate(async () => {
    const map = (
      window as unknown as {
        __navPlannerMap?: {
          getSource(id: string): { getData(): Promise<GeoJSON.FeatureCollection> } | undefined;
        };
      }
    ).__navPlannerMap;
    const data = await map?.getSource("planned-route")?.getData();
    return (data?.features ?? []).map((feature) => ({
      day: feature.properties?.day as number,
      approximate: feature.properties?.approximate === true,
      points: feature.geometry.type === "LineString" ? feature.geometry.coordinates.length : 0,
    }));
  });

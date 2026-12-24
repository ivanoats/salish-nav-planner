import type {
  CurrentPredictionsProvider,
  CurrentPredictionsRequest,
} from "@/application/ports/current-predictions-provider";
import type { CurrentEvent, CurrentEventType } from "@/domain/tidal";

const ENDPOINT = "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter";

/** NOAA asks callers to identify themselves; this is that identifier. */
const APPLICATION = "salish-nav-planner";

/**
 * Currents are astronomical, so a prediction made today is the same one
 * made next week. Cached for a day purely to be a good citizen of a free
 * public API.
 */
const CACHE_SECONDS = 86_400;

interface NoaaCurrentPrediction {
  readonly Type?: string;
  readonly Time?: string;
  readonly Velocity_Major?: number | string;
}

interface NoaaResponse {
  readonly current_predictions?: { readonly cp?: readonly NoaaCurrentPrediction[] };
  readonly error?: { readonly message?: string };
}

/** "20260815" — the only date format the datagetter accepts. */
const toCompactDate = (atMs: number): string =>
  new Date(atMs).toISOString().slice(0, 10).replace(/-/g, "");

const EVENT_TYPES: Record<string, CurrentEventType> = {
  slack: "slack",
  flood: "maxFlood",
  ebb: "maxEbb",
};

/**
 * NOAA hands back "2026-08-15 00:21" with no offset, so the request asks
 * for GMT and this reads it as such. Requesting local time instead would
 * mean re-deriving the station's DST rules to get back to an instant.
 */
const NOAA_TIME = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/;

const toEpochMs = (time: string): number | null => {
  // The shape is checked before parsing because V8's fallback parser is
  // lenient to the point of being dangerous here: it reads the garbage
  // "notTa date:00Z" as the year 2000 rather than NaN. One malformed row
  // would then plant an event a quarter-century away, and since the
  // interpolation below brackets a time between two events, that single
  // row would corrupt every prediction for the pass rather than being
  // skipped as unreadable.
  if (!NOAA_TIME.test(time)) return null;
  const parsed = Date.parse(`${time.replace(" ", "T")}:00Z`);
  return Number.isNaN(parsed) ? null : parsed;
};

/**
 * Slack and maximum currents from NOAA's Tides & Currents service, which
 * covers the US side of the border — Deception Pass, Cattle Pass, Agate
 * Passage, Admiralty Inlet and the rest of Puget Sound.
 */
export class NoaaCurrentPredictions implements CurrentPredictionsProvider {
  // These two adapters hold no state, so the method never touches `this`
  // and JS-0105 suggests making it static. It cannot be: the port is
  // consumed polymorphically — RegionalCurrentPredictions dispatches
  // through `this.noaa.predictions(...)` on the interface — and a static
  // method would not satisfy it. Suppressed rather than given a field it
  // does not need.
  // skipcq: JS-0105
  async predictions({
    station,
    fromMs,
    toMs,
  }: CurrentPredictionsRequest): Promise<readonly CurrentEvent[]> {
    const url = new URL(ENDPOINT);
    url.searchParams.set("product", "currents_predictions");
    url.searchParams.set("application", APPLICATION);
    url.searchParams.set("station", station.id);
    url.searchParams.set("begin_date", toCompactDate(fromMs));
    url.searchParams.set("end_date", toCompactDate(toMs));
    url.searchParams.set("time_zone", "gmt");
    url.searchParams.set("interval", "MAX_SLACK");
    url.searchParams.set("units", "english");
    url.searchParams.set("format", "json");
    if (station.bin !== undefined) {
      url.searchParams.set("bin", String(station.bin));
    }

    if ((station.id === "PUG1701" && station.bin === 33) ||
        (station.id === "PUG1628" && station.bin === 13)) {
      // Turning points alone understate the ebb at the benchmark ETA.
      const samples = new URL(url);
      samples.searchParams.set("interval", "6");
      const [turns, series] = await Promise.all([fetchRows(url), fetchRows(samples)]);
      return sampledPredictions(turns, series);
    }
    return turningPoints(await fetchRows(url));
  }
}

async function fetchRows(url: URL) {
  const response = await fetch(url, { next: { revalidate: CACHE_SECONDS } });
  if (!response.ok) {
    throw new Error(`NOAA returned ${response.status} for station ${url.searchParams.get("station")}`);
  }

  const payload = (await response.json()) as NoaaResponse;
  if (payload.error?.message !== undefined) {
    throw new Error(`NOAA: ${payload.error.message}`);
  }

  return payload.current_predictions?.cp ?? [];
}

function turningPoints(rows: readonly NoaaCurrentPrediction[]): CurrentEvent[] {
  const events: CurrentEvent[] = [];

  for (const prediction of rows) {
    const type = EVENT_TYPES[(prediction.Type ?? "").toLowerCase()];
    if (type === undefined || prediction.Time === undefined) continue;

    const atMs = toEpochMs(prediction.Time);
    if (atMs === null) continue;

    events.push({
      type,
      atMs,
      speedKnots: Math.abs(Number(prediction.Velocity_Major ?? 0)),
    });
  }

  return events.sort((a, b) => a.atMs - b.atMs);
}

// Keep NOAA's exact slack times for the wait display. A sampled zero
// alone does not identify a slack, and an absent series gives no advice.
function sampledPredictions(turns: readonly NoaaCurrentPrediction[], rows: readonly NoaaCurrentPrediction[]) {
  const events = new Map<number, CurrentEvent>();
  for (const row of rows) {
    const atMs = toEpochMs(row.Time ?? "");
    const velocity = Number(row.Velocity_Major);
    if (atMs === null || !String(row.Velocity_Major ?? "").trim() || !Number.isFinite(velocity)) continue;
    events.set(atMs, {
      type: velocity < 0 ? "ebbSample" : "floodSample",
      atMs,
      speedKnots: Math.abs(velocity),
    });
  }
  if (events.size === 0) return [];
  const slacks = turningPoints(turns).filter((turn) => turn.type === "slack");
  return [...events.values(), ...slacks].sort((a, b) => a.atMs - b.atMs);
}

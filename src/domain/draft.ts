import type { Shallow } from "@ivanoats/water-routing";

/** A common cruising sloop. */
export const DEFAULT_DRAFT_FEET = 6;
export const MIN_DRAFT_FEET = 0;
/** The network carries depths up to 17 ft, which is this plus the margin. */
export const MAX_DRAFT_FEET = 15;
/** Water to keep under the keel at low tide, for swell and soundings that have changed. */
export const UNDER_KEEL_MARGIN_FEET = 2;

export const clampDraft = (feet: number): number =>
  Number.isFinite(feet) ? Math.min(MAX_DRAFT_FEET, Math.max(MIN_DRAFT_FEET, feet)) : MIN_DRAFT_FEET;

/** Charted depth the boat needs, including the margin above. */
export const depthFor = (draftFeet: number): number => draftFeet + UNDER_KEEL_MARGIN_FEET;

const bandText = ({ leastFeet, mostFeet }: Shallow): string => {
  if (mostFeet === 0) return "dries at low tide";
  if (mostFeet === null) {
    return leastFeet === 0
      ? "has a charted rock, wreck or obstruction"
      : `is charted as little as ${leastFeet} ft deep`;
  }
  return leastFeet === mostFeet ? `is charted ${leastFeet} ft deep` : `is charted ${leastFeet} to ${mostFeet} ft deep`;
};

const minutesText = (degrees: number, positive: string, negative: string): string => {
  const tenths = Math.round(Math.abs(degrees) * 600);
  return `${Math.floor(tenths / 600)}°${((tenths % 600) / 10).toFixed(1)}′${degrees < 0 ? negative : positive}`;
};

/** What to tell a skipper about the shallows on a leg, or null where there are none. */
export const shallowsNote = (shallows: readonly Shallow[], draftFeet: number): string | null => {
  const [first] = shallows;
  if (first === undefined) return null;
  const worst = shallows.reduce((a, b) =>
    b.leastFeet < a.leastFeet ||
      (b.leastFeet === a.leastFeet && (b.mostFeet ?? Infinity) < (a.mostFeet ?? Infinity)) ? b : a);
  const miles = shallows.reduce((sum, { nm }) => sum + nm, 0);
  const length = miles < 0.05 ? "under 0.1" : miles.toFixed(1);
  const at = `${minutesText(worst.lat, "N", "S")} ${minutesText(worst.lon, "E", "W")}`;
  const where = shallows.length === 1
    ? `for ${length} nm near ${at}, which ${bandText(worst)}`
    : `in ${shallows.length} places, ${length} nm in all. The shallowest, near ${at}, ${bandText(worst)}`;
  return `May be too shallow at low tide ${where}. You need ${depthFor(draftFeet)} ft.`;
};

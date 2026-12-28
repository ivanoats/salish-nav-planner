import type { Location } from "@/domain/location";

// These paths share a 24-unit view box between the key and MapLibre's sprite.
export const locationSymbols = {
  anchor: "M15 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M12 8v13 M7 11h10 M3 14c1 5 5 6 9 8 4-2 8-3 9-8 M3 18v-4l3 1 M21 18v-4l-3 1",
  pin: "M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0 M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
};

// The distance tables have no facility classification. A harbour, bay or
// offshore approach alone is no evidence that a boat can anchor there.
export function locationSymbol(location: Pick<Location, "name" | "itineraryName">) {
  return !location.itineraryName && /\b(marina|anchorage)\b/i.test(location.name)
    ? "anchor"
    : "pin";
}

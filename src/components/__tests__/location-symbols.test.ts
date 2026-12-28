import { expect, it } from "vitest";
import { locationSymbol } from "../map/location-symbols";

it("reserves anchors for named marinas and anchorages", () => {
  expect(locationSymbol({ name: "Bell Harbor Marina, Elliott Bay" })).toBe("anchor");
  expect(locationSymbol({ name: "South Anchorage" })).toBe("anchor");
  expect(locationSymbol({ name: "Friday Harbor" })).toBe("pin");
  expect(locationSymbol({ name: "Marina", itineraryName: "Offshore approach" })).toBe("pin");
});

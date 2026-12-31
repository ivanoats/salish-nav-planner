import { describe, expect, it } from "vitest";
import { clampDraft, depthFor, shallowsNote } from "../draft";

const shallow = { lat: 48.5, lon: -122.51, leastFeet: 6, mostFeet: 12, nm: 0.3 };

describe("draft", () => {
  it("adds water under the keel", () => {
    expect(depthFor(6)).toBe(8);
  });

  it("stays within what the network has depths for", () => {
    expect([clampDraft(-1), clampDraft(4.5), clampDraft(99), clampDraft(Number.NaN)]).toEqual([0, 4.5, 15, 0]);
  });
});

describe("shallowsNote", () => {
  it("is empty where the water is deep enough", () => {
    expect(shallowsNote([], 6)).toBeNull();
  });

  it("gives the length, the shallowest place and the depth needed", () => {
    expect(shallowsNote([shallow, { ...shallow, leastFeet: 12, mostFeet: 18, nm: 0.4 }], 6)).toBe(
      "May be too shallow at low tide in 2 places, 0.7 nm in all. The shallowest, near " +
      "48°30.0′N 122°30.6′W, is charted 6 to 12 ft deep. You need 8 ft."
    );
  });

  it.each([
    [{ leastFeet: 0, mostFeet: 0 }, "dries at low tide"],
    [{ leastFeet: 0, mostFeet: null }, "has a charted rock, wreck or obstruction"],
    [{ leastFeet: 5, mostFeet: null }, "is charted as little as 5 ft deep"],
    [{ leastFeet: 5, mostFeet: 5 }, "is charted 5 ft deep"],
  ])("describes %o", (band, words) => {
    expect(shallowsNote([{ ...shallow, ...band, nm: 0.02 }], 6)).toContain(`${words}. You need`);
    expect(shallowsNote([{ ...shallow, ...band, nm: 0.02 }], 6)).toContain("for under 0.1 nm near 48°30.0′N 122°30.6′W, which ");
  });

  it("rounds minutes up into the next degree", () => {
    expect(shallowsNote([{ ...shallow, lat: 48.99999 }], 6)).toContain("49°0.0′N");
  });
});

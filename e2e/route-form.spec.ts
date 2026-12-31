import { expect, pickLocation, test } from "./fixtures";

const boat = (page: import("@playwright/test").Page) => ({
  mast: page.getByRole("spinbutton", { name: "Mast (ft)" }),
  draft: page.getByRole("spinbutton", { name: "Draft (ft)" }),
});

test("shows the result by the stops and swaps them", async ({ page, pageErrors }) => {
  await page.goto("/");
  const start = page.getByRole("combobox", { name: "Start" });
  const destination = page.getByRole("combobox", { name: "Destination" });
  await pickLocation(page, "Start", "Anacortes");
  await pickLocation(page, "Destination", "Deer Harbor");

  const result = page.getByRole("group", { name: "Trip result" });
  await expect(result).toBeInViewport();
  await expect(result).toContainText("22.2 nm · 3:42 underway");
  await expect(result).toContainText("Arrive about 11:42 at 6 kt");

  await page.getByRole("button", { name: "Swap start and destination" }).click();
  await expect(start).toHaveValue("Deer Harbor");
  await expect(destination).toHaveValue("Anacortes");
  await expect(page).toHaveURL((url) => url.searchParams.get("s") === "deer_harbor.anacortes");

  await page.getByRole("button", { name: "2", exact: true }).click();
  await expect(page.getByRole("button", { name: "Swap start and destination" })).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

test("keeps the boat and recent places for the next visit", async ({ page, pageErrors }) => {
  await page.goto("/");
  const { mast, draft } = boat(page);
  await mast.fill("62");
  await draft.fill("7");
  // An empty box is not a boat with no mast.
  await mast.fill("");
  await mast.blur();
  await expect(mast).toHaveValue("62");
  await pickLocation(page, "Start", "Port Townsend");

  await page.goto("/");
  await expect(mast).toHaveValue("62");
  await expect(draft).toHaveValue("7");
  await page.getByRole("combobox", { name: "Destination" }).click();
  await expect(page.getByRole("option").filter({ visible: true }).first()).toHaveText("Port Townsend");
  expect(pageErrors).toEqual([]);
});

test("a shared trip uses its own boat and leaves the saved one alone", async ({ page }) => {
  await page.goto("/");
  const { mast, draft } = boat(page);
  await mast.fill("62");

  await page.goto("/?v=2&s=port_ludlow.port_townsend&d=2026-08-24&t=480&a=3&b=8&k=6&m=40&f=4&w=0");
  await expect(mast).toHaveValue("40");
  await expect(draft).toHaveValue("4");

  await page.goto("/");
  await expect(mast).toHaveValue("62");
});

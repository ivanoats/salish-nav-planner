import { dayItems, drawnRoute, expect, pickLocation, test } from "./fixtures";

test("the speed field keeps a half-typed number while it is being edited", async ({ page }) => {
  // The regression fixed in #25: "7." used to snap back to "7" before the
  // "5" could follow it, so typing "7.5" landed as 75. (Chromium reports a
  // half-typed "7." as "7" through `.value`, so only the end state is
  // checkable — which is the one that broke.)
  await page.goto("/");
  const speed = page.getByRole("spinbutton", { name: "Speed (kt)" });

  await speed.selectText();
  await speed.pressSequentially("7.5");
  await expect(speed).toHaveValue("7.5");
  await expect(page.getByText(/at 7\.5 kt reaches/)).toBeVisible();

  await speed.selectText();
  await speed.press("Backspace");
  await expect(speed).toHaveValue("");
  await speed.blur();
  await expect(speed).toHaveValue("7.5");
});

test("a mast too tall for a fixed bridge routes the long way round", async ({ page }) => {
  await page.goto("/");
  await pickLocation(page, "Start", "Port Ludlow");
  await pickLocation(page, "Destination", "Port Townsend");

  // 50 ft plus 3 ft of masthead gear clears the canal's 57.7 ft span.
  const day = dayItems(page).first();
  await expect(day).toContainText("13.0 nm");
  await expect(day).toContainText("via Port Townsend Canal");
  await expect(day).toContainText("Port Townsend Canal Bridge · 57.7 ft · clears");

  // 60 ft needs 63 ft, so the canal is out.
  await page.getByRole("spinbutton", { name: "Mast (ft)" }).fill("60");
  await expect(day).toContainText("20.0 nm");
  await expect(day).toContainText("via Admiralty Inlet");
  await expect(day).not.toContainText("via Port Townsend Canal");
  await expect(day).not.toContainText("Port Townsend Canal Bridge");
  await expect(page).toHaveURL((url) => url.searchParams.get("m") === "60");
});

for (const [from, to] of [
  ["Port Ludlow", "Port Townsend"],
  ["Port Townsend", "Port Ludlow"],
] as const) {
  test(`draft changes the warning and route from ${from} to ${to} and stays in the link`, async ({ page }) => {
    await page.goto("/");
    await pickLocation(page, "Start", from);
    await pickLocation(page, "Destination", to);
    const day = dayItems(page).first();
    const draft = page.getByRole("spinbutton", { name: "Draft (ft)" });
    await expect(draft).toHaveValue("6");

    await expect(day).toContainText("May be too shallow at low tide");
    await expect(day).toContainText("You need 8 ft.");

    await draft.fill("8");
    await expect(day).toContainText("via Port Townsend Canal");
    await expect(day).toContainText("You need 10 ft.");

    // At 14 ft required, the mesh rules out the canal. The outside track
    // has no shallow bands, so the canal warning must disappear.
    await draft.fill("12");
    await expect(day).toContainText("via Admiralty Inlet");
    await expect(day).not.toContainText("May be too shallow at low tide");
    await expect(page).toHaveURL((url) => url.searchParams.get("f") === "12");

    await page.reload();
    await expect(draft).toHaveValue("12");
    await expect(day).toContainText("via Admiralty Inlet");
  });
}

test("the day buttons set the trip length", async ({ page }) => {
  await page.goto("/");
  const three = page.getByRole("button", { name: "3", exact: true });

  await three.click();

  await expect(three).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "1", exact: true })).toHaveAttribute(
    "aria-pressed",
    "false"
  );
  await expect(page.getByRole("combobox", { name: "Day 1 destination" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "End at (optional)" })).toBeVisible();
});

test("right-angle lane crossings redraw the track and stay in the link", async ({ page }) => {
  await page.goto("/");
  await pickLocation(page, "Start", "Kingston");
  await pickLocation(page, "Destination", "Edmonds");
  const day = dayItems(page).first();
  await expect(day).toContainText("Kingston (offshore approach)");
  await expect(day).toContainText("4.4 nm");
  await expect.poll(async () => (await drawnRoute(page))[0]?.approximate).toBe(false);

  const option = page.getByRole("checkbox", { name: "Cross shipping lanes at right angles" });
  await expect(option).not.toBeChecked();
  await option.check();
  await expect(day).toContainText("except to cross at right angles");
  await expect(day).toContainText("4.4 nm");
  await expect(page).toHaveURL((url) => url.searchParams.get("x") === "1");

  await page.reload();
  await expect(option).toBeChecked();
  await expect(day).toContainText("except to cross at right angles");

  await option.uncheck();
  await expect(day).not.toContainText("at right angles");
  await expect(page).toHaveURL((url) => !url.searchParams.has("x"));
});

test("says when the lane data cannot be loaded", async ({ page }) => {
  await page.route("**/data/traffic-lanes.json", (route) => route.fulfill({ status: 503 }));
  await page.goto("/");
  await pickLocation(page, "Start", "Kingston");
  await pickLocation(page, "Destination", "Edmonds");
  await page.getByRole("checkbox", { name: "Cross shipping lanes at right angles" }).check();
  await expect(page.getByText("Lane data unavailable.")).toBeVisible();
});

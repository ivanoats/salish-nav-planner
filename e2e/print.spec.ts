import { expect, test } from "./fixtures";

test("a dark-mode itinerary prints with dark text on white paper", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.route("**/data/salish-mesh.json", (route) => route.fulfill({ status: 503 }));
  await page.goto("/?v=2&s=port_ludlow.port_townsend&d=2026-08-24&t=480&a=3&b=8&k=6&m=50&w=0");

  const sidebar = page.getByRole("complementary", { name: "Trip planner controls" });
  const total = sidebar.getByText("13.0 nm", { exact: true });
  await expect(total).toBeVisible();
  await page.emulateMedia({ media: "print", colorScheme: "dark" });

  await expect(sidebar).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(total).toHaveCSS("color", "rgb(28, 26, 21)");
  await expect(sidebar.getByText("depart 08:00")).toHaveCSS("color", "rgb(91, 85, 72)");
  await expect(sidebar.getByText(/approximate track.*may cross land/i).first())
    .toHaveCSS("color", "rgb(138, 90, 0)");
});

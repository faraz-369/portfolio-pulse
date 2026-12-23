import { expect, test } from "@playwright/test";

test("a visitor opens the view-only demo without an account", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "Try the demo" }).click();
  await page.waitForURL("**/dashboard");
  await expect(page.getByText("Demo Visitor").first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Upload report" })).toHaveCount(0);

  await page.goto("/companies");
  await expect(page.getByText("Northstar Finance").first()).toBeVisible();

  await page.goto("/analytics");
  await expect(page.getByRole("heading", { name: "Analytics" })).toBeVisible();

  await page.goto("/reporting");
  await expect(page).toHaveURL(/\/forbidden$/);
});

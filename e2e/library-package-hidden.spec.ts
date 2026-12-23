import { expect, test, type Locator, type Page } from "@playwright/test";

import { NEEDS_SUPABASE, addSled, hasSupabase, signUp, uniqueEmail } from "./helpers";

// Migration 24 gives every owner a built-in package named "Library" that holds
// their task defaults. It must never appear among their own packages or in
// Complete Package, where it would sort before "Pre-season" and be preselected.
// Before Migration 24 there is no such package and this test still passes.

test.skip(!hasSupabase, NEEDS_SUPABASE);

const visible = (locator: Locator) => locator.filter({ visible: true });
const label = (scope: Page | Locator, text: string, exact = false) => visible(scope.getByLabel(text, { exact }));
const board = (page: Page) => visible(page.getByTestId("maintenance-board"));

test("the built-in Library package is never offered as one of your packages", async ({ page }) => {
  await signUp(page, uniqueEmail("library-hidden"));
  const sledId = await addSled(page, { make: "Polaris", model: "RMK", year: "2024", odometer: "1000" });

  await page.goto("/garage/library");
  await label(page, "New task", true).fill("Check brakes");
  await visible(page.getByRole("button", { name: "Add task" })).click();
  await expect(page.getByTestId("library-tasks")).toContainText("Check brakes");
  await label(page, "New package", true).fill("Pre-season");
  await visible(page.getByRole("button", { name: "Add package" })).click();
  const card = page.getByTestId("package-card").filter({ hasText: "Pre-season" });
  await label(card, "Add a task to Pre-season").selectOption({ label: "Check brakes" });
  await card.getByRole("button", { name: "Add", exact: true }).click();
  await expect(card.getByRole("listitem").filter({ hasText: "Check brakes" })).toBeVisible();
  await expect(page.getByTestId("package-card")).toHaveCount(1);

  await page.goto(`/garage/${sledId}`);
  await visible(board(page).getByRole("button", { name: "Add to board" })).first().click();
  const add = page.getByRole("dialog", { name: "Add to board" });
  await label(add, "Task", true).selectOption({ label: "Check brakes" });
  await label(add, "Every … miles", true).fill("500");
  await add.getByRole("button", { name: "Add to board" }).click();
  await expect(add).toBeHidden();

  await visible(board(page).getByRole("button", { name: "Complete package" })).click();
  const sheet = page.getByRole("dialog", { name: "Complete package" });
  const options = label(sheet, "Package", true).locator("option");
  await expect(options).toHaveText(["Pre-season"]);
});

import { expect, test, type Locator, type Page } from "@playwright/test";

import { NEEDS_SUPABASE, addSled, hasSupabase, signUp, uniqueEmail } from "./helpers";

// Maintenance package templates (Migration 19): set up, apply, synchronize,
// task details, duplicate, copy from a board and Recently Deleted choices.
test.skip(!hasSupabase, NEEDS_SUPABASE);
test.setTimeout(180_000);

test.afterEach(async ({ page }, testInfo) => {
  if (testInfo.status === testInfo.expectedStatus) return;
  const text = await page.locator("body").innerText().catch(() => "(no body)");
  console.log(`[${testInfo.title}] url=${page.url()}\n${text.slice(0, 3000)}`);
});

const visible = (locator: Locator) => locator.filter({ visible: true });
const label = (scope: Page | Locator, text: string, exact = false) => visible(scope.getByLabel(text, { exact }));
const board = (page: Page) => visible(page.getByTestId("maintenance-board"));
const boardRow = (page: Page, task: string) => board(page).getByTestId("board-row").filter({ has: page.getByText(task, { exact: true }) });
const packageTask = (page: Page, task: string) => visible(page.getByTestId("package-task")).filter({ has: page.getByText(task, { exact: true }) });

async function next(page: Page, name = "Next") {
  await page.getByRole("button", { name, exact: true }).click();
}

test("set up a package, apply it to two snowmobiles, synchronize, duplicate and copy", async ({ page }) => {
  await signUp(page, uniqueEmail("packages"));
  const sledA = await addSled(page, { make: "Polaris", model: "RMK", year: "2024", odometer: "1000" });
  const sledB = await addSled(page, { make: "Ski-Doo", model: "Summit", year: "2023", odometer: "2000" });

  // Library: tasks and a package (the existing card).
  await page.goto("/garage/library");
  for (const task of ["Change oil", "Inspect belt", "Grease suspension"]) {
    await label(page, "New task", true).fill(task);
    await visible(page.getByRole("button", { name: "Add task" })).click();
    await expect(page.getByTestId("library-tasks")).toContainText(task);
  }
  await label(page, "New package", true).fill("Preseason");
  await visible(page.getByRole("button", { name: "Add package" })).click();
  const card = page.getByTestId("package-card").filter({ hasText: "Preseason" });
  for (const task of ["Change oil", "Inspect belt", "Grease suspension"]) {
    await label(card, "Add a task to Preseason").selectOption({ label: task });
    await card.getByRole("button", { name: "Add", exact: true }).click();
    await expect(card.getByRole("listitem").filter({ hasText: task })).toBeVisible();
  }

  // Package page: one task's settings, then two at once.
  await card.getByRole("link", { name: "Schedules, apply & synchronize" }).click();
  await expect(page.getByTestId("package-page")).toBeVisible();
  await expect(packageTask(page, "Change oil")).toContainText("Not scheduled");
  await packageTask(page, "Change oil").getByRole("button", { name: "Settings for Change oil" }).click();
  let dialog = page.getByRole("dialog", { name: "Change oil" });
  await expect(dialog.getByText("Done before SledWerx?")).toHaveCount(0);
  await expect(dialog.getByText("Paused")).toHaveCount(0);
  await label(dialog, "Every … miles", true).fill("2500");
  await dialog.getByRole("button", { name: "Save settings" }).click();
  await expect(dialog).toBeHidden();
  await expect(packageTask(page, "Change oil")).toContainText("Replace every 2,500 mi");

  await page.getByRole("button", { name: "Select", exact: true }).click();
  await page.getByRole("button", { name: "Select Inspect belt" }).click();
  await page.getByRole("button", { name: "Select Grease suspension" }).click();
  await page.getByRole("button", { name: "Edit settings (2)" }).click();
  dialog = page.getByRole("dialog", { name: "Edit settings" });
  await expect(dialog.getByTestId("bulk-tasks")).toContainText("Inspect belt, Grease suspension");
  await dialog.getByText("Inspection only", { exact: true }).click();
  await label(dialog, "Every … miles", true).fill("500");
  await dialog.getByRole("button", { name: "Save for 2 tasks" }).click();
  await expect(dialog).toBeHidden();
  await expect(packageTask(page, "Inspect belt")).toContainText("Check: every 500 mi");
  await expect(packageTask(page, "Grease suspension")).toContainText("Check: every 500 mi");

  // Snowmobile B already has Change oil on its board (a different schedule).
  await page.goto(`/garage/${sledB}`);
  await visible(board(page).getByRole("button", { name: "Add to board" })).first().click();
  dialog = page.getByRole("dialog", { name: "Add to board" });
  await label(dialog, "Task", true).selectOption({ label: "Change oil" });
  await label(dialog, "Every … miles", true).fill("3000");
  await dialog.getByRole("button", { name: "Add to board" }).click();
  await expect(dialog).toBeHidden();

  // Apply to both snowmobiles from the package page.
  await page.goto("/garage/library");
  await page.getByTestId("package-card").filter({ hasText: "Preseason" }).getByRole("link", { name: "Schedules, apply & synchronize" }).click();
  await page.getByRole("link", { name: "Apply to snowmobiles" }).click();
  await expect(page.getByTestId("apply-flow")).toBeVisible();
  await page.getByTestId("apply-sleds").getByRole("button", { name: /Polaris RMK/ }).click();
  await page.getByTestId("apply-sleds").getByRole("button", { name: /Ski-Doo Summit/ }).click();
  await next(page);
  await expect(page.getByTestId("apply-tasks").getByRole("button", { pressed: true })).toHaveCount(3);
  await next(page);
  await expect(page.getByText("Start tracking now").first()).toBeVisible();
  await next(page, "Review");
  await expect(page.getByTestId("apply-summary")).toContainText("5 added · 1 skipped");
  const onBoard = page.locator('[data-testid="outcome-row"][data-outcome="on_board"]');
  await expect(onBoard).toContainText("Already on the board");
  await onBoard.getByRole("button", { name: "Compare settings" }).click();
  await expect(onBoard.getByTestId("compare")).toContainText("3,000 mi");
  await expect(onBoard.getByTestId("compare")).toContainText("2,500 mi");
  await page.getByTestId("apply-confirm").click();
  await expect(page.getByTestId("apply-done")).toContainText("Preseason applied.");
  await expect(page.getByTestId("apply-done")).toContainText("3 added");
  await expect(page.getByTestId("apply-done")).toContainText("2 added · 1 skipped");

  // Task details on snowmobile A: source and status; then customize it there.
  await page.goto(`/garage/${sledA}`);
  await expect(boardRow(page, "Change oil")).toBeVisible();
  await expect(boardRow(page, "Inspect belt")).toBeVisible();
  await boardRow(page, "Change oil").getByRole("button", { name: "Schedule for Change oil" }).click();
  dialog = page.getByRole("dialog", { name: "Change oil" });
  await expect(dialog.getByTestId("package-link")).toContainText("From package: Preseason");
  await expect(dialog.getByTestId("package-link-status")).toHaveText("Up to date");
  await expect(dialog.getByTestId("tracking-start")).toContainText("Tracking from today");
  await label(dialog, "Every … miles", true).fill("2000");
  await dialog.getByRole("button", { name: "Save schedule" }).click();
  await expect(dialog).toBeHidden();
  await boardRow(page, "Change oil").getByRole("button", { name: "Schedule for Change oil" }).click();
  await expect(page.getByRole("dialog", { name: "Change oil" }).getByTestId("package-link-status")).toHaveText("Changed on this snowmobile");
  await page.getByRole("dialog", { name: "Change oil" }).getByRole("button", { name: "Close" }).click();

  // Change the package; synchronize: customized items are flagged and not selected.
  await page.goto("/garage/library");
  await page.getByTestId("package-card").filter({ hasText: "Preseason" }).getByRole("link", { name: "Schedules, apply & synchronize" }).click();
  await expect(page.getByTestId("package-usage")).toContainText("Used on 2 snowmobiles");
  await packageTask(page, "Inspect belt").getByRole("button", { name: "Settings for Inspect belt" }).click();
  dialog = page.getByRole("dialog", { name: "Inspect belt" });
  await label(dialog, "Every … miles", true).fill("600");
  await dialog.getByRole("button", { name: "Save settings" }).click();
  await expect(dialog).toBeHidden();
  await packageTask(page, "Change oil").getByRole("button", { name: "Settings for Change oil" }).click();
  dialog = page.getByRole("dialog", { name: "Change oil" });
  await label(dialog, "Every … miles", true).fill("3500");
  await dialog.getByRole("button", { name: "Save settings" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId("package-usage")).toContainText("out of date");

  await page.getByRole("link", { name: "Synchronize" }).click();
  await next(page, "Review");
  const sledASync = page.getByTestId("sync-sled").filter({ hasText: "Polaris RMK" });
  const oil = sledASync.locator('[data-testid="sync-item"]').filter({ hasText: "Change oil" });
  await expect(oil).toHaveAttribute("data-customized", "true");
  await expect(oil).toContainText("Changed on this snowmobile");
  await expect(oil.getByRole("checkbox")).not.toBeChecked();
  await expect(oil.getByTestId("compare")).toContainText("2,000 mi");
  await expect(oil.getByTestId("compare")).toContainText("3,500 mi");
  const belt = sledASync.locator('[data-testid="sync-item"]').filter({ hasText: "Inspect belt" });
  await expect(belt.getByRole("checkbox")).toBeChecked();
  // Snowmobile B: its own Change oil was skipped, so it is offered (not selected).
  const sledBSync = page.getByTestId("sync-sled").filter({ hasText: "Ski-Doo Summit" });
  await expect(sledBSync.locator('[data-testid="outcome-row"][data-outcome="on_board"]')).toContainText("Change oil");
  await expect(page.getByTestId("sync-confirm")).toHaveText("Synchronize · 2 updated");
  await page.getByTestId("sync-confirm").click();
  await expect(page.getByTestId("sync-done")).toContainText("Synchronized");

  await page.goto(`/garage/${sledA}`);
  await expect(boardRow(page, "Change oil")).toContainText("2,000 mi");
  await expect(boardRow(page, "Inspect belt")).toContainText("600 mi");

  // Synchronize one item from its task details.
  await boardRow(page, "Change oil").getByRole("button", { name: "Schedule for Change oil" }).click();
  dialog = page.getByRole("dialog", { name: "Change oil" });
  await expect(dialog.getByTestId("package-link-status")).toContainText("Package updated since");
  await dialog.getByRole("link", { name: "Synchronize from package" }).click();
  await expect(page.getByTestId("sync-flow")).toBeVisible();
  await next(page, "Review");
  await expect(page.getByTestId("sync-item")).toHaveCount(1);
  await expect(page.getByTestId("sync-item").getByRole("checkbox")).toBeChecked();
  await page.getByTestId("sync-confirm").click();
  await expect(page.getByTestId("sync-done")).toBeVisible();
  await page.getByRole("link", { name: "Open board" }).click();
  await expect(boardRow(page, "Change oil")).toContainText("3,500 mi");

  // Recently Deleted: remove a task from A's board, then apply that task again.
  await boardRow(page, "Grease suspension").getByRole("button", { name: "Schedule for Grease suspension" }).click();
  dialog = page.getByRole("dialog", { name: "Grease suspension" });
  page.once("dialog", (d) => d.accept());
  await dialog.getByRole("button", { name: "Remove from board" }).click();
  await expect(boardRow(page, "Grease suspension")).toHaveCount(0);
  await visible(board(page).getByRole("button", { name: "Add tasks or package" })).click();
  await page.getByTestId("add-package-list").getByRole("link", { name: /Preseason/ }).click();
  await expect(page.getByTestId("apply-flow")).toBeVisible();
  await page.getByRole("button", { name: "Deselect all" }).click();
  await page.getByTestId("apply-tasks").getByRole("button", { name: /Grease suspension/ }).click();
  await next(page);
  await next(page, "Review");
  const deleted = page.locator('[data-testid="outcome-row"][data-outcome="recently_deleted"]');
  await expect(deleted).toContainText("In Recently Deleted");
  await deleted.getByText("Restore with package", { exact: true }).click();
  await page.getByTestId("apply-confirm").click();
  await expect(page.getByTestId("apply-done")).toContainText("1 restored");
  await page.goto(`/garage/${sledA}`);
  await expect(boardRow(page, "Grease suspension")).toBeVisible();

  // Duplicate, then copy settings from B's configured board into the copy.
  await page.goto("/garage/library");
  await page.getByTestId("package-card").filter({ hasText: "Preseason" }).first().getByRole("link", { name: "Schedules, apply & synchronize" }).click();
  await page.getByRole("button", { name: "Duplicate" }).click();
  dialog = page.getByRole("dialog", { name: "Duplicate package" });
  await label(dialog, "New package name").fill("Preseason copy");
  await dialog.getByRole("button", { name: "Duplicate" }).click();
  await expect(page).toHaveURL(/duplicated=1/);
  await expect(page.getByText("Package duplicated")).toBeVisible();
  await expect(packageTask(page, "Change oil")).toContainText("Replace every 3,500 mi");
  await page.getByRole("button", { name: "Copy from a board" }).click();
  dialog = page.getByRole("dialog", { name: "Copy from a board" });
  await label(dialog, "Snowmobile").selectOption({ label: "Ski-Doo Summit" });
  await expect(dialog.getByTestId("copy-items")).toContainText("Change oil");
  await dialog.getByRole("button", { name: /^Copy \d+ to package$/ }).click();
  await expect(page.getByText(/^Copied:/)).toBeVisible();
  await expect(packageTask(page, "Change oil")).toContainText("Replace every 3,000 mi");
});

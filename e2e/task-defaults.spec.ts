import { expect, test, type Locator, type Page } from "@playwright/test";

import { NEEDS_SUPABASE, addSled, hasSupabase, signUp, uniqueEmail } from "./helpers";

// Master Maintenance Templates (Item 7g, Migration 24): task defaults set
// once in the library, duplicate suggestions, packages that use the defaults,
// copying into the defaults (keep or replace), adding every task to a new
// snowmobile in one step, and boards changed only through Synchronize.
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
const libraryTask = (page: Page, task: string) => page.getByTestId("library-task").filter({ has: page.getByText(task, { exact: true }) });

async function next(page: Page, name = "Next") {
  await page.getByRole("button", { name, exact: true }).click();
}

async function addTask(page: Page, name: string) {
  await label(page, "New task", true).fill(name);
  await visible(page.getByRole("button", { name: "Add task" })).click();
  await expect(libraryTask(page, name)).toBeVisible();
}

test("set defaults once, add every task to a new snowmobile, and keep packages and boards in step", async ({ page }) => {
  await signUp(page, uniqueEmail("defaults"));
  const sledA = await addSled(page, { make: "Polaris", model: "RMK", year: "2024", odometer: "1000" });

  // A new task with its defaults (the board's own schedule form).
  await page.goto("/garage/library");
  await label(page, "New task", true).fill("Chaincase oil");
  await page.getByText("Set its default maintenance settings now").click();
  const form = page.getByTestId("new-task-form");
  await expect(form.getByText("Done before SledWerx?")).toHaveCount(0);
  await label(form, "Every … miles", true).fill("1000");
  await label(form, "Notes (optional)").fill("Synthetic chaincase oil, 8 oz.");
  await visible(page.getByRole("button", { name: "Add task" })).click();
  await expect(libraryTask(page, "Chaincase oil").getByTestId("task-notes")).toHaveText("Synthetic chaincase oil, 8 oz.");
  await expect(libraryTask(page, "Chaincase oil").getByTestId("task-defaults")).toHaveText("Replace every 1,000 mi");
  await addTask(page, "Spark plugs");
  await addTask(page, "Drive belt");
  await expect(libraryTask(page, "Drive belt").getByTestId("task-defaults")).toHaveText("No defaults");
  await expect(page.getByTestId("defaults-count")).toHaveText("1 of 3 tasks have default settings.");

  // Duplicate detection before saving.
  await label(page, "New task", true).fill("chain case oil");
  await expect(page.getByTestId("similar-tasks")).toContainText("Chaincase oil");
  await expect(page.getByTestId("similar-tasks")).toContainText("Replace every 1,000 mi");
  await expect(visible(page.getByRole("button", { name: "Create anyway" }))).toBeVisible();
  await label(page, "New task", true).fill("");

  // A package: new items start with the task defaults.
  await label(page, "New package", true).fill("Pre-season");
  await visible(page.getByRole("button", { name: "Add package" })).click();
  const card = page.getByTestId("package-card").filter({ hasText: "Pre-season" });
  for (const task of ["Chaincase oil", "Spark plugs"]) {
    await label(card, "Add a task to Pre-season").selectOption({ label: task });
    await card.getByRole("button", { name: "Add", exact: true }).click();
    await expect(card.getByRole("listitem").filter({ hasText: task })).toBeVisible();
  }
  await card.getByRole("link", { name: "Schedules, apply & synchronize" }).click();
  await expect(packageTask(page, "Chaincase oil")).toContainText("Replace every 1,000 mi");
  await expect(packageTask(page, "Chaincase oil").getByTestId("defaults-tag")).toHaveText("Uses task defaults");
  // The Library is not one of the packages (nor in Complete Package).
  await page.goto("/garage/library");
  await expect(page.getByTestId("package-card")).toHaveCount(1);

  // Task defaults: several at once, showing which packages follow.
  await page.getByRole("link", { name: "Set up defaults" }).click();
  await expect(page.getByRole("heading", { name: "Task defaults" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Duplicate" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Remove / })).toHaveCount(0);
  await page.getByRole("button", { name: "Select", exact: true }).click();
  await page.getByRole("button", { name: "Select Spark plugs" }).click();
  await page.getByRole("button", { name: "Select Drive belt" }).click();
  await page.getByRole("button", { name: "Edit settings (2)" }).click();
  let dialog = page.getByRole("dialog", { name: "Edit defaults" });
  await dialog.getByText("Inspection only", { exact: true }).click();
  await label(dialog, "Every … miles", true).fill("500");
  await expect(dialog.getByTestId("impact-follow")).toContainText("Pre-season: Spark plugs");
  await expect(dialog.getByTestId("impact-follow").getByRole("listitem")).toHaveCount(1);
  await dialog.getByRole("button", { name: "Save for 2 tasks" }).click();
  await expect(dialog).toBeHidden();
  await expect(packageTask(page, "Spark plugs")).toContainText("Check: every 500 mi");
  await expect(page.getByTestId("package-usage")).toContainText("3 with defaults");

  // A new snowmobile: every task in one step, from its empty board.
  await page.goto(`/garage/${sledA}`);
  await page.getByTestId("add-from-library").click();
  await expect(page.getByTestId("apply-flow")).toBeVisible();
  await expect(page.getByTestId("apply-tasks").getByRole("button", { pressed: true })).toHaveCount(3);
  await page.getByRole("button", { name: "Deselect all" }).click();
  await expect(page.getByTestId("apply-tasks").getByRole("button", { pressed: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Select all", exact: true }).click();
  await next(page);
  await expect(page.getByText("Start tracking now").first()).toBeVisible();
  await next(page, "Review");
  await expect(page.getByTestId("apply-summary")).toContainText("3 added");
  await page.getByTestId("apply-confirm").click();
  await expect(page.getByTestId("apply-done")).toContainText("Tasks added with their defaults.");
  await page.goto(`/garage/${sledA}`);
  for (const task of ["Chaincase oil", "Spark plugs", "Drive belt"]) await expect(boardRow(page, task)).toBeVisible();
  await boardRow(page, "Chaincase oil").getByRole("button", { name: "Schedule for Chaincase oil" }).click();
  dialog = page.getByRole("dialog", { name: "Chaincase oil" });
  await expect(dialog.getByTestId("package-link")).toContainText("From your task defaults");
  await expect(dialog.getByTestId("package-link-status")).toHaveText("Up to date");
  await expect(dialog.getByTestId("tracking-start")).toContainText("Tracking from today");
  await expect(dialog.getByTestId("board-task-notes")).toContainText("Synthetic chaincase oil, 8 oz.");
  await dialog.getByRole("button", { name: "Close" }).click();
  await boardRow(page, "Spark plugs").getByRole("button", { name: "Schedule for Spark plugs" }).click();
  await expect(page.getByRole("dialog", { name: "Spark plugs" }).getByTestId("board-task-notes")).toHaveCount(0);
  await page.getByRole("dialog", { name: "Spark plugs" }).getByRole("button", { name: "Close" }).click();

  // A second package with its own settings for the oil change.
  await page.goto("/garage/library");
  await label(page, "New package", true).fill("Track day");
  await visible(page.getByRole("button", { name: "Add package" })).click();
  const track = page.getByTestId("package-card").filter({ hasText: "Track day" });
  await label(track, "Add a task to Track day").selectOption({ label: "Chaincase oil" });
  await track.getByRole("button", { name: "Add", exact: true }).click();
  await expect(track.getByRole("listitem").filter({ hasText: "Chaincase oil" })).toBeVisible();
  await track.getByRole("link", { name: "Schedules, apply & synchronize" }).click();
  await packageTask(page, "Chaincase oil").getByRole("button", { name: "Settings for Chaincase oil" }).click();
  dialog = page.getByRole("dialog", { name: "Chaincase oil" });
  await label(dialog, "Every … miles", true).fill("1500");
  await dialog.getByRole("button", { name: "Save settings" }).click();
  await expect(dialog).toBeHidden();
  await expect(packageTask(page, "Chaincase oil").getByTestId("defaults-tag")).toContainText("Own settings");

  // Change a default: the package follows; the board waits for Synchronize.
  await page.goto("/garage/library");
  await libraryTask(page, "Chaincase oil").getByRole("link", { name: /Edit defaults/ }).click();
  dialog = page.getByRole("dialog", { name: "Chaincase oil" });
  await label(dialog, "Every … miles", true).fill("800");
  await expect(dialog.getByTestId("impact-follow")).toContainText("Pre-season: Chaincase oil");
  await expect(dialog.getByTestId("impact-own")).toContainText("Track day: Chaincase oil");
  await expect(dialog.getByTestId("impact-follow")).not.toContainText("Track day");
  await dialog.getByRole("button", { name: "Save defaults" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId("review-boards")).toContainText("Snowmobile boards weren't changed");
  await page.goto(`/garage/${sledA}`);
  await expect(boardRow(page, "Chaincase oil")).toContainText("1,000 mi");
  await page.goto("/garage/library");
  await page.getByRole("link", { name: "Set up defaults" }).click();
  await visible(page.getByRole("link", { name: "Synchronize", exact: true })).click();
  await next(page, "Review");
  const oil = page.locator('[data-testid="sync-item"]').filter({ hasText: "Chaincase oil" });
  await expect(oil.getByRole("checkbox")).toBeChecked();
  await expect(oil.getByTestId("compare")).toContainText("1,000 mi");
  await expect(oil.getByTestId("compare")).toContainText("800 mi");
  await page.getByTestId("sync-confirm").click();
  await expect(page.getByTestId("sync-done")).toContainText("Synchronized");
  await page.goto(`/garage/${sledA}`);
  await expect(boardRow(page, "Chaincase oil")).toContainText("800 mi");

  // The customized package item kept its own settings.
  await page.goto("/garage/library");
  await page.getByTestId("package-card").filter({ hasText: "Track day" }).getByRole("link", { name: "Schedules, apply & synchronize" }).click();
  await expect(packageTask(page, "Chaincase oil")).toContainText("Replace every 1,500 mi");

  // Shared notes: edited once, shown on the board.
  await page.goto("/garage/library");
  await libraryTask(page, "Chaincase oil").getByRole("button", { name: "Edit notes for Chaincase oil" }).click();
  await label(page, "Notes for Chaincase oil").fill("Synthetic chaincase oil, 10 oz.");
  await page.getByRole("button", { name: "Save notes" }).click();
  await expect(libraryTask(page, "Chaincase oil").getByTestId("task-notes")).toHaveText("Synthetic chaincase oil, 10 oz.");
  await page.goto(`/garage/${sledA}`);
  await boardRow(page, "Chaincase oil").getByRole("button", { name: "Schedule for Chaincase oil" }).click();
  await expect(page.getByRole("dialog", { name: "Chaincase oil" }).getByTestId("board-task-notes")).toContainText("Synthetic chaincase oil, 10 oz.");
});

test("copy a configured board into the defaults, keeping or replacing existing ones; Add to board fills them in", async ({ page }) => {
  await signUp(page, uniqueEmail("defaults-copy"));
  const sled = await addSled(page, { make: "Ski-Doo", model: "Summit", year: "2023", odometer: "2000" });
  await page.goto("/garage/library");
  await label(page, "New task", true).fill("Track tension");
  await page.getByText("Set its default maintenance settings now").click();
  await label(page.getByTestId("new-task-form"), "Every … miles", true).fill("300");
  await visible(page.getByRole("button", { name: "Add task" })).click();
  await expect(libraryTask(page, "Track tension")).toBeVisible();
  await addTask(page, "Carbides");

  // Configure the board by hand (Track tension differs from its defaults).
  await page.goto(`/garage/${sled}`);
  for (const [task, miles] of [
    ["Carbides", "1500"],
    ["Track tension", "250"],
  ]) {
    await visible(board(page).getByRole("button", { name: "Add to board" })).first().click();
    const add = page.getByRole("dialog", { name: "Add to board" });
    await label(add, "Task", true).selectOption({ label: task });
    if (task === "Track tension") await expect(add.getByTestId("defaults-prefilled")).toBeVisible();
    await label(add, "Every … miles", true).fill(miles);
    await add.getByRole("button", { name: "Add to board" }).click();
    await expect(add).toBeHidden();
  }

  // Copy from that board: no defaults → selected; other defaults → kept unless ticked.
  await page.goto("/garage/library");
  await page.getByRole("link", { name: "Set up defaults" }).click();
  await page.getByRole("button", { name: "Copy from a board" }).click();
  const dialog = page.getByRole("dialog", { name: "Copy from a board" });
  await label(dialog, "Snowmobile", true).selectOption({ label: "Ski-Doo Summit" });
  const carbides = dialog.locator('[data-testid="copy-items"] li').filter({ hasText: "Carbides" });
  const tension = dialog.locator('[data-testid="copy-items"] li').filter({ hasText: "Track tension" });
  await expect(carbides).toHaveAttribute("data-status", "no_defaults");
  await expect(carbides.getByRole("checkbox")).toBeChecked();
  await expect(tension).toHaveAttribute("data-status", "different");
  await expect(tension).toContainText("Current defaults: Replace every 300 mi");
  await expect(tension.getByRole("checkbox")).not.toBeChecked();
  await dialog.getByRole("button", { name: "Copy 1 to task defaults" }).click();
  await expect(dialog).toBeHidden();
  await expect(packageTask(page, "Carbides")).toContainText("Replace every 1,500 mi");
  await expect(packageTask(page, "Track tension")).toContainText("Replace every 300 mi");

  // A second snowmobile: Add to board fills in the defaults and links the item.
  const other = await addSled(page, { make: "Lynx", model: "Boondocker", year: "2024", odometer: "10" });
  await page.goto(`/garage/${other}`);
  await visible(board(page).getByRole("button", { name: "Add to board" })).first().click();
  const add = page.getByRole("dialog", { name: "Add to board" });
  await label(add, "Task", true).selectOption({ label: "Carbides" });
  await expect(add.getByTestId("defaults-prefilled")).toBeVisible();
  await expect(label(add, "Every … miles", true)).toHaveValue("1500");
  await add.getByRole("button", { name: "Add to board" }).click();
  await expect(add).toBeHidden();
  await boardRow(page, "Carbides").getByRole("button", { name: "Schedule for Carbides" }).click();
  await expect(page.getByRole("dialog", { name: "Carbides" }).getByTestId("package-link")).toContainText("From your task defaults");
});

import { expect, test, type Page } from "@playwright/test";

import { NEEDS_SUPABASE, hasSupabase, signIn, signUp, uniqueEmail } from "./helpers";

// Trip Checklist (Migration 22): templates, starting a checklist, Quick Add,
// categories, notes, order, ticking, hiding completed, reset, save as
// template, removing, the template staying unchanged, and two devices in sync.
test.skip(!hasSupabase, NEEDS_SUPABASE);

test.afterEach(async ({ page }, testInfo) => {
  if (testInfo.status === testInfo.expectedStatus) return;
  const text = await page.locator("body").innerText().catch(() => "(no body)");
  console.log(`[${testInfo.title}] url=${page.url()}\n${text.slice(0, 1500)}`);
});

const visible = (locator: ReturnType<Page["locator"]>) => locator.filter({ visible: true });
const items = (page: Page) => page.getByTestId("checklist-item");
const labels = (page: Page) => page.getByTestId("checklist").getByTestId("checklist-item").locator(".card-title");

async function quickAdd(page: Page, label: string, category?: string) {
  if (category) await page.getByLabel("Add to category").selectOption({ label: category });
  await page.getByLabel("New item").fill(label);
  await page.getByLabel("New item").press("Enter");
  await expect(page.getByLabel("New item")).toHaveValue("");
  await expect(page.getByLabel("New item")).toBeFocused();
}

/** Waits until every change has saved (the server copy matches the screen after a reload). */
async function reloadAndWait(page: Page) {
  await page.waitForTimeout(800);
  await page.reload();
  await expect(page.getByTestId("checklist")).toBeVisible();
}

async function openTripChecklist(page: Page) {
  const nav = page.getByRole("navigation", { name: "Main" });
  await visible(nav.getByRole("link", { name: "Trip Checklist" })).first().click();
  await expect(page).toHaveURL(/\/garage\/checklists$/);
  await expect(page.getByRole("heading", { level: 1, name: "Trip Checklist" })).toBeVisible();
}

test("Trip Checklist: templates, a trip from a template, ticking, reset, save as template and remove", async ({ page }) => {
  await signUp(page, uniqueEmail("trip"));
  await openTripChecklist(page);
  await expect(visible(page.getByRole("link", { name: "Trip Checklist" })).first()).toHaveAttribute("aria-current", "page");

  // A template with categories, items and a note.
  await page.getByRole("button", { name: "New template" }).click();
  await page.getByRole("dialog", { name: "New template" }).getByLabel("Template name").fill("Weekend ride");
  await page.getByRole("button", { name: "Create template" }).click();
  await expect(page).toHaveURL(/\/garage\/checklists\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId("checklist")).toHaveAttribute("data-kind", "template");
  const templateUrl = page.url();

  await page.getByLabel("New category").fill("Riding gear");
  await page.getByRole("button", { name: "Add category" }).click();
  await page.getByLabel("New category").fill("Tools");
  await page.getByRole("button", { name: "Add category" }).click();
  await expect(page.getByRole("heading", { name: "Tools" })).toBeVisible();
  await quickAdd(page, "Phone charger");
  await quickAdd(page, "Helmet", "Riding gear");
  await quickAdd(page, "Gloves", "Riding gear");
  await quickAdd(page, "Spare plugs", "Tools");
  await expect(labels(page)).toHaveText(["Phone charger", "Helmet", "Gloves", "Spare plugs"]);

  // Reorder: Gloves above Helmet, Tools above Riding gear.
  await page.getByRole("button", { name: "Move Gloves up" }).click();
  await page.getByRole("button", { name: "Move Tools up" }).click();
  await expect(labels(page)).toHaveText(["Phone charger", "Spare plugs", "Gloves", "Helmet"]);

  // A note on an item.
  await page.getByRole("button", { name: "Edit Helmet" }).click();
  const edit = page.getByRole("dialog", { name: "Edit item" });
  await edit.getByLabel("Notes (optional)").fill("Check the visor");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Check the visor")).toBeVisible();
  await page.getByRole("button", { name: "Done editing" }).click();

  await reloadAndWait(page);
  await expect(labels(page)).toHaveText(["Phone charger", "Spare plugs", "Gloves", "Helmet"]);
  await expect(page.getByText("Check the visor")).toBeVisible();

  // Start a trip from the template, with trip details.
  await page.goto("/garage/checklists");
  await expect(page.getByTestId("template")).toHaveCount(1);
  await expect(page.getByTestId("template")).toContainText("4 items");
  await page.getByRole("button", { name: "Start Weekend ride" }).click();
  const start = page.getByRole("dialog", { name: "Start a checklist" });
  await expect(start.getByRole("radio", { name: /Weekend ride/ })).toBeChecked();
  await start.getByLabel("Trip name (optional)").fill("Tug Hill");
  await start.getByLabel("Destination (optional)").fill("Tug Hill, NY");
  await start.getByLabel("Departure date (optional)").fill("2027-01-15");
  await start.getByRole("button", { name: "Start checklist" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Tug Hill" })).toBeVisible();
  await expect(page.getByText("Tug Hill, NY")).toBeVisible();
  await expect(page.getByText("Fri, Jan 15, 2027")).toBeVisible();
  await expect(page.getByText("From template “Weekend ride”")).toBeVisible();
  await expect(page.getByTestId("checklist-progress")).toContainText("0 of 4 done");
  const tripUrl = page.url();

  // Large checkboxes; ticking counts; hide and show completed.
  const helmet = page.getByRole("checkbox", { name: "Helmet" });
  expect((await helmet.boundingBox())!.height).toBeGreaterThanOrEqual(56);
  await helmet.click();
  await page.getByRole("checkbox", { name: "Gloves" }).click();
  await expect(helmet).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("checklist-progress")).toContainText("2 of 4 done");
  await expect(page.getByRole("region", { name: "Riding gear" })).toContainText("2/2");
  await page.getByRole("button", { name: "Hide completed" }).click();
  await expect(items(page)).toHaveCount(2);
  await expect(page.getByTestId("hidden-count")).toHaveText("2 completed items hidden");
  await reloadAndWait(page);
  await expect(items(page)).toHaveCount(2); // remembered
  await page.getByRole("button", { name: "Show completed" }).click();
  await expect(items(page)).toHaveCount(4);

  // Quick Add on the trip, and editing the trip, never change the template.
  await quickAdd(page, "Snacks");
  await page.getByRole("button", { name: "Edit list" }).click();
  await page.getByRole("button", { name: "Edit Phone charger" }).click();
  await page.getByRole("dialog", { name: "Edit item" }).getByRole("button", { name: "Delete item" }).click();
  await page.getByRole("dialog", { name: "Edit item" }).getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("button", { name: "Done editing" }).click();
  await expect(page.getByTestId("checklist-progress")).toContainText("2 of 4 done");

  // Finish: All done, then Reset (with confirmation).
  await page.getByRole("checkbox", { name: "Spare plugs" }).click();
  await page.getByRole("checkbox", { name: "Snacks" }).click();
  await expect(page.getByTestId("all-done")).toBeVisible();
  await page.getByTestId("all-done").getByRole("button", { name: "Reset" }).click();
  await page.getByRole("dialog", { name: "Reset all checkboxes?" }).getByRole("button", { name: "Reset" }).click();
  await expect(page.getByTestId("checklist-progress")).toContainText("0 of 4 done");
  await reloadAndWait(page);
  await expect(page.getByTestId("checklist-progress")).toContainText("0 of 4 done");

  // Save the trip as a new template.
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("button", { name: "Save as template" }).click();
  const save = page.getByRole("dialog", { name: "Save as template" });
  await save.getByLabel("Template name").fill("Tug Hill trip");
  await save.getByRole("button", { name: "Save template" }).click();
  await expect(page.getByTestId("checklist-message")).toContainText("Saved template “Tug Hill trip”");

  // The original template is unchanged.
  await page.goto(templateUrl);
  await expect(labels(page)).toHaveText(["Phone charger", "Spare plugs", "Gloves", "Helmet"]);

  // Remove the finished trip: the templates stay.
  await page.goto(tripUrl);
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("button", { name: "Remove checklist" }).click();
  await page.getByRole("dialog", { name: "Remove this checklist?" }).getByRole("button", { name: "Remove" }).click();
  await expect(page).toHaveURL(/\/garage\/checklists$/);
  await expect(page.getByTestId("active-checklist")).toHaveCount(0);
  await expect(page.getByTestId("template")).toHaveCount(2);

  // Duplicate and delete a template.
  await page.getByRole("button", { name: "Duplicate Weekend ride" }).click();
  await expect(page.getByTestId("template")).toHaveCount(3);
  await page.getByRole("button", { name: "Delete Weekend ride (copy)" }).click();
  await page.getByRole("dialog", { name: "Delete this template?" }).getByRole("button", { name: "Delete" }).click();
  await expect(page.getByTestId("template")).toHaveCount(2);
  await expect(page.getByTestId("template").filter({ hasText: "Tug Hill trip" })).toContainText("4 items");
});

test("Trip Checklist: a blank checklist stays in sync between two devices", async ({ page, browser }) => {
  const email = uniqueEmail("trip-sync");
  await signUp(page, email);
  await page.goto("/garage/checklists");
  await page.getByRole("button", { name: "Start a checklist" }).click();
  const start = page.getByRole("dialog", { name: "Start a checklist" });
  await expect(start.getByRole("radio", { name: /Blank checklist/ })).toBeChecked();
  await start.getByRole("button", { name: "Start checklist" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Trip checklist" })).toBeVisible();
  await quickAdd(page, "Fuel");
  await quickAdd(page, "Oil");
  await page.waitForTimeout(800);

  // The same account on a second device.
  const other = await browser.newContext();
  const phone = await other.newPage();
  await phone.goto(`/login?next=${encodeURIComponent(new URL(page.url()).pathname)}`);
  await signIn(phone, email);
  await expect(phone.getByRole("checkbox", { name: "Fuel" })).toBeVisible();
  await phone.getByRole("checkbox", { name: "Fuel" }).click();
  await expect(phone.getByTestId("checklist-progress")).toContainText("1 of 2 done");
  await phone.waitForTimeout(800);

  // The first device picks it up when it is shown again (and every 15 seconds).
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByRole("checkbox", { name: "Fuel" })).toHaveAttribute("aria-checked", "true", { timeout: 20_000 });
  await expect(page.getByTestId("checklist-progress")).toContainText("1 of 2 done");
  await other.close();
});

test("Trip Checklist is private to its owner", async ({ page, browser }) => {
  await signUp(page, uniqueEmail("trip-owner"));
  await page.goto("/garage/checklists");
  await page.getByRole("button", { name: "New template" }).click();
  await page.getByRole("dialog", { name: "New template" }).getByLabel("Template name").fill("Private list");
  await page.getByRole("button", { name: "Create template" }).click();
  await expect(page).toHaveURL(/\/garage\/checklists\/[0-9a-f-]{36}$/);
  const url = new URL(page.url()).pathname;

  const other = await browser.newContext();
  const stranger = await other.newPage();
  await signUp(stranger, uniqueEmail("trip-stranger"));
  await stranger.goto(url);
  await expect(stranger.getByTestId("checklist")).toHaveCount(0);
  await stranger.goto("/garage/checklists");
  await expect(stranger.getByText("Private list")).toHaveCount(0);
  await other.close();
});

test("the main navigation stays readable with Trip Checklist added", async ({ page }) => {
  await signUp(page, uniqueEmail("trip-nav"));
  const nav = visible(page.getByRole("navigation", { name: "Main" }));
  const entries = nav.locator("a, button");
  const names = test.info().project.name === "mobile"
    ? ["My Snowmobiles", "Garage Board", "Parts", "Trip Checklist", "More"]
    : ["My Snowmobiles", "Garage Board", "Tasks & packages", "Parts", "Parts Fiche", "Trip Checklist"];
  await expect(entries).toHaveText(names);
  // Every label fits: no word is cut off or overflows its button.
  for (const entry of await entries.all()) {
    const fits = await entry.evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
    expect(fits, await entry.innerText()).toBe(true);
  }
  if (test.info().project.name === "mobile") {
    await openNavItemFromMore(page, "Parts Fiche");
    await expect(page).toHaveURL(/\/garage\/fiche$/);
  }
});

async function openNavItemFromMore(page: Page, label: string) {
  await visible(page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: "More" })).click();
  const sheet = page.getByRole("dialog", { name: "More" });
  await expect(sheet.getByRole("link")).toHaveText(["Tasks & packages", "Parts Fiche"]);
  await sheet.getByRole("link", { name: label }).click();
  await expect(sheet).toBeHidden();
}

test("Trip Checklist: finish, reopen and reset a checklist; finished ones sort last and sync", async ({ page, browser }) => {
  const email = uniqueEmail("trip-finish");
  await signUp(page, email);
  await page.goto("/garage/checklists");

  // A blank trip first, then a newer one from a template (newest is listed first).
  await page.getByRole("button", { name: "Start a checklist" }).click();
  let start = page.getByRole("dialog", { name: "Start a checklist" });
  await start.getByLabel("Trip name (optional)").fill("Trip B");
  await start.getByRole("button", { name: "Start checklist" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Trip B" })).toBeVisible();

  await page.goto("/garage/checklists");
  await page.getByRole("button", { name: "New template" }).click();
  await page.getByRole("dialog", { name: "New template" }).getByLabel("Template name").fill("Day ride");
  await page.getByRole("button", { name: "Create template" }).click();
  await expect(page).toHaveURL(/\/garage\/checklists\/[0-9a-f-]{36}$/);
  const templateUrl = page.url();
  await quickAdd(page, "Fuel");
  await quickAdd(page, "Helmet");
  await page.waitForTimeout(800);
  await page.goto("/garage/checklists");
  await page.getByRole("button", { name: "Start Day ride" }).click();
  start = page.getByRole("dialog", { name: "Start a checklist" });
  await start.getByLabel("Trip name (optional)").fill("Trip A");
  await start.getByRole("button", { name: "Start checklist" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Trip A" })).toBeVisible();
  const tripUrl = page.url();

  // Finishing with an unticked item asks first.
  await page.getByRole("checkbox", { name: "Fuel" }).click();
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("button", { name: "Finish checklist" }).click();
  const confirm = page.getByRole("dialog", { name: "Finish with items unticked?" });
  await expect(confirm).toContainText("1 item isn’t ticked yet.");
  await confirm.getByRole("button", { name: "Finish anyway" }).click();
  await expect(page.getByTestId("finished")).toContainText("Finished");
  await page.waitForTimeout(800);

  // The list: finished below the ones in use, greyed, marked Finished.
  await page.goto("/garage/checklists");
  const cards = page.getByTestId("active-checklist");
  await expect(cards.locator(".card-title")).toHaveText(["Trip B", "Trip A"]);
  await expect(cards.nth(1)).toHaveAttribute("data-finished", "yes");
  await expect(cards.nth(1).getByTestId("finished-badge")).toContainText("Finished");
  await expect(cards.nth(0).getByTestId("finished-badge")).toHaveCount(0);

  // Another device sees it finished.
  const other = await browser.newContext();
  const phone = await other.newPage();
  await phone.goto(`/login?next=${encodeURIComponent(new URL(tripUrl).pathname)}`);
  await signIn(phone, email);
  await expect(phone.getByTestId("finished")).toBeVisible();

  // Reopen, here; the other device picks it up.
  await page.goto(tripUrl);
  await page.getByTestId("finished").getByRole("button", { name: "Reopen" }).click();
  await expect(page.getByTestId("finished")).toHaveCount(0);
  await page.waitForTimeout(800);
  await phone.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(phone.getByTestId("finished")).toHaveCount(0, { timeout: 20_000 });
  await other.close();

  // All ticked: Finish needs no confirmation.
  await page.getByRole("checkbox", { name: "Helmet" }).click();
  await page.getByTestId("all-done").getByRole("button", { name: "Finish checklist" }).click();
  await expect(page.getByTestId("finished")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // Reset clears the boxes and brings it back into use.
  await page.getByTestId("finished").getByRole("button", { name: "Reset" }).click();
  const reset = page.getByRole("dialog", { name: "Reset all checkboxes?" });
  await expect(reset).toContainText("back in use");
  await reset.getByRole("button", { name: "Reset" }).click();
  await expect(page.getByTestId("finished")).toHaveCount(0);
  await expect(page.getByTestId("checklist-progress")).toContainText("0 of 2 done");
  await reloadAndWait(page);
  await expect(page.getByTestId("finished")).toHaveCount(0);
  await expect(page.getByTestId("checklist-progress")).toContainText("0 of 2 done");

  // The template is unchanged and never shows as finished.
  await page.goto(templateUrl);
  await expect(labels(page)).toHaveText(["Fuel", "Helmet"]);
  await expect(page.getByTestId("finished")).toHaveCount(0);

  // Remove still works on a finished checklist; the template stays.
  await page.goto(tripUrl);
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("button", { name: "Finish checklist" }).click();
  await page.getByRole("dialog", { name: "Finish with items unticked?" }).getByRole("button", { name: "Finish anyway" }).click();
  await page.getByTestId("finished").getByRole("button", { name: "Remove checklist" }).click();
  await page.getByRole("dialog", { name: "Remove this checklist?" }).getByRole("button", { name: "Remove" }).click();
  await expect(page).toHaveURL(/\/garage\/checklists$/);
  await expect(page.getByTestId("active-checklist").locator(".card-title")).toHaveText(["Trip B"]);
  await expect(page.getByTestId("template").filter({ hasText: "Day ride" })).toContainText("2 items");
});

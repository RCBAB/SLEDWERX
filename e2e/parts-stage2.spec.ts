import { expect, test, type Locator, type Page } from "@playwright/test";

import { NEEDS_SUPABASE, addSled, hasSupabase, signUp, uniqueEmail } from "./helpers";

// Parts Inventory, Stage 2: inventory parts in the Maintenance Board and
// Garage Board completion windows, Parts Needed on issues (availability,
// shortages, deduction when resolving) and CSV import.
test.skip(!hasSupabase, NEEDS_SUPABASE);

test.afterEach(async ({ page }, testInfo) => {
  if (testInfo.status === testInfo.expectedStatus) return;
  const text = await page.locator("body").innerText().catch(() => "(no body)");
  console.log(`[${testInfo.title}] url=${page.url()}\n${text.slice(0, 2000)}`);
});

const visible = (locator: Locator) => locator.filter({ visible: true });
const label = (scope: Page | Locator, text: string) => visible(scope.getByLabel(text, { exact: true }));
const onHand = (page: Page) => page.getByTestId("part-on-hand");
const board = (page: Page) => visible(page.getByTestId("maintenance-board"));
const boardRow = (page: Page, task: string) => board(page).getByTestId("board-row").filter({ has: page.getByText(task, { exact: true }) });
const history = (page: Page) => page.locator("#service-history").getByTestId("service-record");

async function addLocation(page: Page, name: string) {
  await page.goto("/garage/parts/locations");
  await visible(page.getByRole("button", { name: "Add location" })).first().click();
  const dialog = page.getByRole("dialog", { name: "Add location" });
  await label(dialog, "Name").fill(name);
  await dialog.getByRole("button", { name: "Add location" }).click();
  await expect(dialog).toBeHidden();
}

async function addPart(page: Page, part: { name: string; number?: string; quantity: string; location?: string }) {
  await page.goto("/garage/parts");
  await page.getByRole("button", { name: "Quick Add" }).click();
  const dialog = page.getByRole("dialog", { name: "Quick Add" });
  if (part.number) await label(dialog, "Part number (optional)").fill(part.number);
  await label(dialog, "Name").fill(part.name);
  await label(dialog, "Quantity").fill(part.quantity);
  if (part.location) await label(dialog, "Location").selectOption({ label: part.location });
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toBeHidden();
}

async function openPart(page: Page, name: string) {
  await page.goto("/garage/parts");
  await visible(page.getByRole("link", { name: new RegExp(name) })).first().click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}

async function addToBoard(page: Page, task: string, miles: string) {
  await visible(board(page).getByRole("button", { name: "Add to board" })).first().click();
  const dialog = page.getByRole("dialog", { name: "Add to board" });
  await label(dialog, "New task").fill(task);
  await label(dialog, "Every … miles").fill(miles);
  await dialog.getByRole("button", { name: "Add to board" }).click();
  await expect(dialog).toBeHidden();
  await expect(boardRow(page, task)).toBeVisible();
}

/** In a completion window: pick a part from inventory (first source), with a quantity and whether to deduct. */
async function pickFromInventory(dialog: Locator, name: string, quantity: string, deduct = true) {
  await dialog.getByRole("button", { name: /Add from inventory|Add another part/ }).click();
  const picker = dialog.getByTestId("inventory-picker-panel");
  await picker.getByTestId("inventory-picker").getByRole("button", { name: new RegExp(name) }).click();
  await label(picker, "Quantity").fill(quantity);
  if (!deduct) await label(picker, "Deduct from inventory").uncheck();
  await picker.getByRole("button", { name: "Add part" }).click();
  await expect(picker).toBeHidden();
}

test("board completion: optional inventory parts on Mark Done and the Garage Board", async ({ page }) => {
  await signUp(page, uniqueEmail("s2board"));
  await addLocation(page, "Shelf A");
  await addPart(page, { name: "Drive belt", number: "DB-100", quantity: "3", location: "Shelf A" });
  await addPart(page, { name: "Belt dressing", quantity: "5" });
  const sledId = await addSled(page, { make: "Ski-Doo", model: "Summit", year: "2023", odometer: "800", nickname: "Summit" });
  await page.goto(`/garage/${sledId}`);
  await addToBoard(page, "Replace drive belt", "2000");
  await addToBoard(page, "Grease suspension", "500");

  // Without parts: exactly as before.
  await boardRow(page, "Grease suspension").getByRole("button", { name: "Mark Grease suspension done" }).click();
  let dialog = page.getByRole("dialog", { name: "Grease suspension" });
  await expect(dialog.getByTestId("inventory-lines")).toBeVisible();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(history(page)).toHaveCount(1);

  // With two parts: one deducted, one recorded but not deducted. The picker
  // offers only what is left after the lines already chosen.
  await boardRow(page, "Replace drive belt").getByRole("button", { name: "Mark Replace drive belt done" }).click();
  dialog = page.getByRole("dialog", { name: "Replace drive belt" });
  await label(dialog, "Notes (optional)").fill("New belt fitted.");
  await pickFromInventory(dialog, "Drive belt", "2");
  await expect(dialog.getByTestId("inventory-line")).toContainText("2 from Shelf A · will be deducted");
  await dialog.getByRole("button", { name: "Add another part" }).click();
  await expect(dialog.getByTestId("inventory-picker").getByRole("button", { name: /Drive belt/ })).toContainText("1 on hand");
  await dialog.getByTestId("inventory-picker-panel").getByRole("button", { name: "Cancel" }).click();
  await expect(label(dialog, "Notes (optional)")).toHaveValue("New belt fitted.");
  await pickFromInventory(dialog, "Belt dressing", "1", false);
  await expect(dialog.getByTestId("inventory-line")).toHaveCount(2);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(history(page)).toHaveCount(2);
  await expect(boardRow(page, "Replace drive belt")).toHaveAttribute("data-status", "good");

  await openPart(page, "Drive belt");
  await expect(onHand(page)).toHaveText("1");
  await expect(page.getByTestId("part-history")).toContainText("Replace drive belt");
  await openPart(page, "Belt dressing");
  await expect(onHand(page)).toHaveText("5");

  // Garage Board: the same window, the same optional parts.
  await page.goto("/garage/board");
  const sled = visible(page.getByTestId("garage-board")).getByRole("article", { name: "Summit", exact: true });
  await sled.getByRole("button", { name: "Mark Grease suspension done on Summit" }).click();
  dialog = page.getByRole("dialog", { name: "Grease suspension" });
  await pickFromInventory(dialog, "Drive belt", "1");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await openPart(page, "Drive belt");
  await expect(onHand(page)).toHaveText("0");

  // Complete Package: the same optional parts.
  await page.goto("/garage/library");
  await visible(page.getByLabel("New package", { exact: true })).fill("Belt service");
  await visible(page.getByRole("button", { name: "Add package" })).click();
  const pkg = page.getByTestId("package-card").filter({ hasText: "Belt service" });
  await visible(pkg.getByLabel("Add a task to Belt service")).selectOption({ label: "Replace drive belt" });
  await pkg.getByRole("button", { name: "Add", exact: true }).click();
  await expect(pkg.getByRole("listitem").filter({ hasText: "Replace drive belt" })).toBeVisible();
  await page.goto(`/garage/${sledId}`);
  await visible(board(page).getByRole("button", { name: "Complete package" })).click();
  dialog = page.getByRole("dialog", { name: "Complete package" });
  await pickFromInventory(dialog, "Belt dressing", "2");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(history(page).filter({ hasText: "Belt service" })).toHaveCount(1);
  await openPart(page, "Belt dressing");
  await expect(onHand(page)).toHaveText("3");
});

test("issues: parts needed, availability, shortage to the shopping list, deduct when resolving", async ({ page }) => {
  await signUp(page, uniqueEmail("s2issue"));
  await addLocation(page, "Bin 2");
  await addPart(page, { name: "Idler wheel", number: "IW-7", quantity: "2", location: "Bin 2" });
  const sledId = await addSled(page, { make: "Polaris", model: "RMK", year: "2022", odometer: "1500", nickname: "Blue" });
  await page.goto(`/garage/${sledId}`);

  await visible(page.getByRole("button", { name: "Report issue on Blue" })).first().click();
  let dialog = page.getByRole("dialog", { name: "Report issue" });
  await visible(dialog.getByLabel("Title", { exact: true })).fill("Idlers worn");
  await dialog.getByRole("button", { name: "Save issue" }).click();
  await expect(dialog).toBeHidden({ timeout: 15_000 });
  await visible(page.getByTestId("sled-issues")).first().getByTestId("issue-row").filter({ hasText: "Idlers worn" }).getByRole("button").click();
  dialog = page.getByRole("dialog", { name: "Idlers worn" });
  const needed = dialog.getByTestId("parts-needed");
  await expect(needed).toContainText("No parts listed");

  // From inventory: 3 needed, 2 on hand.
  await needed.getByRole("button", { name: "Add part" }).click();
  let form = needed.getByTestId("needed-part-form");
  await form.getByRole("button", { name: "Choose from inventory" }).click();
  await form.getByTestId("inventory-picker").getByRole("button", { name: /Idler wheel/ }).click();
  await expect(label(form, "Part name")).toHaveValue("Idler wheel");
  await label(form, "Quantity").fill("3");
  await form.getByRole("button", { name: "Add part" }).click();
  const idler = needed.getByTestId("needed-part").filter({ hasText: "Idler wheel" });
  await expect(idler).toHaveAttribute("data-status", "partial");
  await expect(idler.getByTestId("needed-status")).toHaveText("Not enough · 2 on hand");
  await expect(idler.getByTestId("needed-sources")).toContainText("Bin 2: 2");
  await expect(idler.getByTestId("needed-shortage")).toContainText("Short 1");

  // Typed by hand, matched by its number in any form: out of stock.
  await needed.getByRole("button", { name: "Add part" }).click();
  form = needed.getByTestId("needed-part-form");
  await label(form, "Part name").fill("Bogie wheel");
  await label(form, "Part number (optional)").fill("BW 9");
  await form.getByRole("button", { name: "Add part" }).click();
  const bogie = needed.getByTestId("needed-part").filter({ hasText: "Bogie wheel" });
  await expect(bogie).toHaveAttribute("data-status", "out");

  // The shortage onto the shopping list, once.
  await idler.getByRole("button", { name: "Add to shopping list" }).click();
  await expect(dialog.getByText("Idler wheel was added to the shopping list.")).toBeVisible();
  await expect(idler.getByTestId("needed-shortage")).toContainText("On the shopping list (Need to order)");

  // Resolve: nothing is deducted unless ticked; tick the idler, 2 from Bin 2.
  await dialog.getByRole("button", { name: "Resolve" }).click();
  const resolve = page.getByRole("dialog", { name: "Resolve issue" });
  const deductions = resolve.getByTestId("resolve-deductions");
  await expect(deductions.getByTestId("resolve-deduction")).toHaveCount(1);
  await label(deductions, "Deduct Idler wheel").check();
  await expect(label(deductions, "Quantity")).toHaveValue("2");
  await resolve.getByText("Fixed by a service record").click();
  await expect(resolve.getByTestId("deductions-by-service")).toBeVisible();
  await resolve.getByText("Fixed or checked (add notes if you like)").click();
  await label(resolve.getByTestId("resolve-deductions"), "Deduct Idler wheel").check();
  await resolve.getByRole("button", { name: "Mark resolved" }).click();
  dialog = page.getByRole("dialog", { name: "Idlers worn" });
  await expect(dialog.getByTestId("issue-resolution")).toBeVisible();

  await openPart(page, "Idler wheel");
  await expect(onHand(page)).toHaveText("0");
  await page.goto("/garage/parts/shopping");
  await expect(page.getByText("Idler wheel")).toBeVisible();
});

test("CSV import: preview with errors, matches and new locations, then import all at once", async ({ page }) => {
  await signUp(page, uniqueEmail("s2import"));
  await addLocation(page, "Shelf A");
  await addPart(page, { name: "Drive belt", number: "417300383", quantity: "1", location: "Shelf A" });

  await page.goto("/garage/parts");
  await page.getByRole("link", { name: "Import CSV" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Import parts" })).toBeVisible();

  // A row with errors: nothing can be imported.
  await page.getByTestId("import-file").setInputFiles({
    name: "parts.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("name,quantity\nPlug,lots\n"),
  });
  await expect(page.getByTestId("import-row")).toContainText("Quantity isn't a number.");
  await expect(page.getByRole("button", { name: "Import 1 row" })).toBeDisabled();

  const csv = [
    "Part Name,Part #,Brand,Condition,Unit price,Qty,Location",
    "Drive belt,417-300-383,Ski-Doo,,,2,shelf a",
    'Spark plug,BR9ECS,NGK,new,"$8.50",8,Parts drawer',
    "Carbide runner,,Woody's,used,,4,",
    "Drive belt,417300383,Ski-Doo,used,60,1,Shelf A",
    "Rebuilt belt,417 300 383,Ski-Doo,rebuilt,,1,",
  ].join("\n");
  await page.getByTestId("import-file").setInputFiles({ name: "parts.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  const rows = page.getByTestId("import-row");
  await expect(rows).toHaveCount(5);
  await expect(rows.nth(0)).toHaveAttribute("data-action", "add");
  await expect(rows.nth(0).getByTestId("import-match")).toContainText("Drive belt");
  await expect(rows.nth(1)).toHaveAttribute("data-action", "new");
  await expect(page.getByTestId("import-new-locations")).toContainText("Parts drawer");
  await expect(page.getByTestId("import-new-locations")).not.toContainText("shelf a");

  // The same number in a condition the card doesn't have: nothing is assumed.
  await expect(rows.nth(3)).toHaveAttribute("data-action", "choose");
  await expect(rows.nth(4)).toHaveAttribute("data-action", "choose");
  await expect(page.getByTestId("import-summary")).toContainText("2 to choose");
  await expect(page.getByRole("button", { name: "Import 5 rows" })).toBeDisabled();
  await rows.nth(3).getByText("Group under Drive belt as Used").click();
  await rows.nth(4).getByText("Create a separate part").click();
  await expect(rows.nth(3)).toHaveAttribute("data-action", "group");
  await expect(rows.nth(4)).toHaveAttribute("data-action", "new");
  await page.getByRole("button", { name: "Import 5 rows" }).click();
  await expect(page.getByTestId("import-done")).toContainText(
    "Imported: 3 new parts, 1 condition grouped under existing parts, stock added on 5 rows, 1 new location.",
  );

  // Grouped: one card, Not set 3 and Used 1 (with the row's price).
  await openPart(page, "Drive belt");
  await expect(onHand(page)).toHaveText("4");
  await expect(page.locator('[data-testid="part-condition"][data-condition="used"]')).toContainText("1");
  await expect(page.getByText("$60.00").first()).toBeVisible();
  await openPart(page, "Rebuilt belt");
  await expect(onHand(page)).toHaveText("1");
  await openPart(page, "Spark plug");
  await expect(onHand(page)).toHaveText("8");
  await openPart(page, "Carbide runner");
  await expect(onHand(page)).toHaveText("4");
});

test("CSV import failure after grouping a condition: the new record is removed and nothing else changes", async ({ page, context }) => {
  const email = uniqueEmail("s2fail");
  console.log(`import-failure user: ${email}`);
  await signUp(page, email);
  await addLocation(page, "Shelf A");
  await addPart(page, { name: "Drive belt", number: "417300383", quantity: "2", location: "Shelf A" });
  await addPart(page, { name: "Spark plug", number: "BR9ECS", quantity: "4", location: "Shelf A" });
  // An existing Used record on the Drive belt card.
  await openPart(page, "Drive belt");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  const add = page.getByRole("dialog", { name: "Add Stock" });
  await add.getByText("Used", { exact: true }).click();
  await label(add, "Quantity").fill("1");
  await add.getByRole("button", { name: "Add Stock" }).click();
  await expect(add).toBeHidden();
  await expect(onHand(page)).toHaveText("3");
  const historyBefore = await page.getByTestId("part-history").locator("li").count();

  // Line 2 groups a new Rebuilt condition under Drive belt (created first);
  // line 3 adds stock to Spark plug, which is deleted before Import, so the
  // import fails after the Rebuilt record exists.
  await page.goto("/garage/parts");
  await page.getByRole("link", { name: "Import CSV" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Import parts" })).toBeVisible();
  const csv = ["name,part_number,condition,quantity,location", "Drive belt,417-300-383,rebuilt,1,New shelf", "Spark plug,BR9ECS,,3,Shelf A"].join("\n");
  await page.getByTestId("import-file").setInputFiles({ name: "parts.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  const rows = page.getByTestId("import-row");
  await expect(rows).toHaveCount(2);
  await rows.nth(0).getByText("Group under Drive belt as Rebuilt").click();
  await expect(rows.nth(1)).toHaveAttribute("data-action", "add");

  const other = await context.newPage();
  await openPart(other, "Spark plug");
  other.once("dialog", (d) => void d.accept());
  await other.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(other).toHaveURL(/\/garage\/parts$/);

  await page.getByRole("button", { name: "Import 2 rows" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Restore this part before changing its stock." })).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: "could not be removed" })).toHaveCount(0);

  // Nothing changed: no Rebuilt record, the same stock and history, no new location.
  await openPart(other, "Drive belt");
  await expect(onHand(other)).toHaveText("3");
  await expect(other.getByTestId("part-condition")).toHaveCount(2);
  await expect(other.locator('[data-testid="part-condition"][data-condition="rebuilt"]')).toHaveCount(0);
  await expect(other.locator('[data-testid="part-condition"][data-condition="used"]')).toContainText("1");
  await expect(other.getByTestId("part-history").locator("li")).toHaveCount(historyBefore);
  await other.goto("/garage/parts/locations");
  await expect(other.getByTestId("locations")).not.toContainText("New shelf");

  // Restore the part and import the same preview again: it succeeds once.
  await other.goto("/garage/parts");
  const deleted = other.getByTestId("inventory-recently-deleted");
  await deleted.locator("summary").click();
  await deleted.getByRole("button", { name: "Restore" }).click();
  await expect(other.getByText("2 parts")).toBeVisible();
  await page.getByRole("button", { name: "Import 2 rows" }).click();
  await expect(page.getByTestId("import-done")).toContainText("1 condition grouped under existing parts, stock added on 2 rows, 1 new location.");
  await openPart(page, "Drive belt");
  await expect(onHand(page)).toHaveText("4");
  await expect(page.locator('[data-testid="part-condition"][data-condition="rebuilt"]')).toContainText("New shelf");
  await openPart(page, "Spark plug");
  await expect(onHand(page)).toHaveText("7");
});

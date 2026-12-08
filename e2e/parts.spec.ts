import { expect, test, type Locator, type Page } from "@playwright/test";

import { NEEDS_SUPABASE, addSled, hasSupabase, signUp, uniqueEmail } from "./helpers";

// Parts Inventory, Stage 1 (Migration 20): inventory, stock changes,
// locations, shopping list, and parts used in a service record.
test.skip(!hasSupabase, NEEDS_SUPABASE);

test.afterEach(async ({ page }, testInfo) => {
  if (testInfo.status === testInfo.expectedStatus) return;
  const text = await page.locator("body").innerText().catch(() => "(no body)");
  console.log(`[${testInfo.title}] url=${page.url()}\n${text.slice(0, 2000)}`);
});

const visible = (locator: Locator) => locator.filter({ visible: true });
const label = (scope: Page | Locator, text: string) => visible(scope.getByLabel(text, { exact: true }));
const onHand = (page: Page) => page.getByTestId("part-on-hand");

async function addLocation(page: Page, name: string) {
  await page.goto("/garage/parts/locations");
  await visible(page.getByRole("button", { name: "Add location" })).first().click();
  const dialog = page.getByRole("dialog", { name: "Add location" });
  await label(dialog, "Name").fill(name);
  await dialog.getByRole("button", { name: "Add location" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId("locations").getByRole("heading", { name })).toBeVisible();
}

async function quickAdd(page: Page, part: { name: string; number?: string; quantity: string; location?: string }) {
  await page.goto("/garage/parts");
  await page.getByRole("button", { name: "Quick Add" }).click();
  const dialog = page.getByRole("dialog", { name: "Quick Add" });
  // The number first: it is checked against the inventory as it is typed.
  if (part.number) await label(dialog, "Part number (optional)").fill(part.number);
  await label(dialog, "Name").fill(part.name);
  await label(dialog, "Quantity").fill(part.quantity);
  if (part.location) await label(dialog, "Location").selectOption({ label: part.location });
  return dialog;
}

async function openPart(page: Page, name: string) {
  await page.goto("/garage/parts");
  await visible(page.getByRole("link", { name: new RegExp(name) })).first().click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}

test("inventory: quick add, duplicate numbers, stock changes, restock alert and view", async ({ page }) => {
  await signUp(page, uniqueEmail("parts"));
  await expect(visible(page.getByRole("link", { name: "Parts" })).first()).toBeVisible();
  await addLocation(page, "Shelf A");
  await addLocation(page, "Bin 3");

  // Quick Add, then Save & Add Another keeps the sheet open.
  let dialog = await quickAdd(page, { name: "Drive belt", number: "417300391", quantity: "2", location: "Shelf A" });
  await dialog.getByRole("button", { name: "Save & Add Another" }).click();
  await expect(dialog.getByText("Drive belt was added.")).toBeVisible();
  await label(dialog, "Name").fill("Spark plug");
  await label(dialog, "Quantity").fill("8");
  await expect(label(dialog, "Location")).toHaveValue(/.+/); // remembered: Shelf A
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("2 parts")).toBeVisible();

  // The same number again (any form): warned as it is typed, before saving,
  // with the part's quantity and location; add stock to it instead.
  dialog = await quickAdd(page, { name: "Belt again", number: "4173-00391", quantity: "1", location: "Bin 3" });
  const warning = dialog.getByTestId("duplicate-warning");
  await expect(warning).toBeVisible();
  await expect(warning).toContainText("Drive belt");
  await expect(warning).toContainText("Shelf A 2");
  await warning.getByRole("button", { name: "Add stock to this part" }).click();
  // No details to enter again. Recommended: where it is already stored; any other location can be chosen.
  const addTo = dialog.getByTestId("add-to-match");
  await expect(addTo.getByTestId("recommended-locations")).toContainText("Shelf A");
  await expect(label(addTo, "Quantity")).toHaveValue("1");
  await label(addTo, "Or choose another location").selectOption({ label: "Bin 3" });
  await addTo.getByRole("button", { name: "Add stock to Drive belt" }).click();
  await expect(dialog).toBeHidden();
  await page.reload();
  await expect(page.getByText("2 parts")).toBeVisible();

  // Search by an alternate form of the number.
  await page.getByPlaceholder("Search by name or any part number").fill("417 300");
  await expect(page.getByText("1 of 2 parts")).toBeVisible();

  await openPart(page, "Drive belt");
  await expect(onHand(page)).toHaveText("3");
  await expect(page.getByTestId("part-stock")).toContainText("Bin 3");

  // Remove more than is at a location: refused with the database's message.
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "Remove Stock" });
  await label(dialog, "Take from").selectOption({ label: "Bin 3 (1 on hand)" });
  await label(dialog, "Quantity").fill("5");
  await dialog.getByText("Damaged", { exact: true }).click();
  await dialog.getByRole("button", { name: "Remove Stock" }).click();
  await expect(dialog.getByText(/Not enough stock: 1 on hand at Bin 3/)).toBeVisible();
  await label(dialog, "Quantity").fill("1");
  await dialog.getByRole("button", { name: "Remove Stock" }).click();
  await expect(dialog).toBeHidden();
  await expect(onHand(page)).toHaveText("2");

  // Transfer between locations.
  await page.getByRole("button", { name: "Transfer", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "Transfer" });
  await label(dialog, "To").selectOption({ label: "Bin 3" });
  await label(dialog, "Quantity").fill("1");
  await dialog.getByRole("button", { name: "Transfer" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId("part-stock")).toContainText("Bin 3");
  await expect(page.getByTestId("part-history")).toContainText("Moved");

  // A minimum makes it low (at or below), with a restock alert.
  await page.getByRole("link", { name: "Edit details" }).click();
  await label(page, "Minimum quantity (optional)").fill("2");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Changes saved.")).toBeVisible();
  await expect(page.getByText("Low stock").first()).toBeVisible();

  await page.goto("/garage/parts");
  const alerts = page.getByTestId("restock-alerts");
  await expect(alerts).toContainText("Drive belt");
  await alerts.getByRole("button", { name: "Add to shopping list" }).click();
  dialog = page.getByRole("dialog", { name: "Add to shopping list" });
  await expect(label(dialog, "Quantity to order")).toHaveValue("1");
  await dialog.getByRole("button", { name: "Add to shopping list" }).click();
  await expect(dialog).toBeHidden();
  // Again: warned that it's already on the list.
  await alerts.getByRole("button", { name: "Add to shopping list" }).click();
  await dialog.getByRole("button", { name: "Add to shopping list" }).click();
  await expect(dialog.getByText(/already on your shopping list/)).toBeVisible();

  // A used spare: stock of another condition joins the same card.
  await page.keyboard.press("Escape");
  await openPart(page, "Drive belt");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "Add Stock" });
  await dialog.getByText("Used", { exact: true }).click();
  await label(dialog, "Quantity").fill("1");
  await label(dialog, "Or choose another location").selectOption({ label: "Bin 3" });
  await dialog.getByRole("button", { name: "Add Stock" }).click();
  await expect(dialog).toBeHidden();
  await expect(onHand(page)).toHaveText("3");
  const used = page.locator('[data-testid="part-condition"][data-condition="used"]');
  await expect(used).toContainText("Bin 3");
  await expect(page.getByTestId("part-history")).toContainText("Used");
  // Removing asks which condition.
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "Remove Stock" });
  await expect(dialog.getByText("Used (1)", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");

  // One card; the condition filter finds it.
  await page.goto("/garage/parts");
  await expect(page.getByText("2 parts")).toBeVisible();
  await expect(page.getByTestId("inventory-cards").getByTestId("condition-summary")).toContainText("Used 1");
  await page.getByRole("button", { name: /Filters/ }).click();
  await label(page, "Condition").selectOption({ label: "Used" });
  await expect(page.getByText("1 of 2 parts")).toBeVisible();
  await label(page, "Condition").selectOption({ label: "Rebuilt" });
  await expect(page.getByText("0 of 2 parts")).toBeVisible();
  await label(page, "Condition").selectOption({ label: "Used" });

  // Compact view is remembered (and filtered the same way).
  await page.getByText("Compact", { exact: true }).click();
  await expect(page.getByTestId("inventory-compact")).toBeVisible();
  await expect(page.getByTestId("inventory-compact").getByTestId("condition-summary")).toContainText("Used 1");
  await expect(page.getByText("1 of 2 parts")).toBeVisible();
  await expect(async () => {
    await page.reload();
    await expect(page.getByTestId("inventory-compact")).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 15_000 });
});

test("locations and shopping list: delete guard, partial receiving", async ({ page }) => {
  await signUp(page, uniqueEmail("shop"));
  await addLocation(page, "Cabinet");
  const dialog = await quickAdd(page, { name: "Track clips", quantity: "4", location: "Cabinet" });
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toBeHidden();

  // A location that holds stock can't be deleted.
  await page.goto("/garage/parts/locations");
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Delete Cabinet" }).click();
  await expect(page.getByText(/This location still holds stock of 1 part/)).toBeVisible();
  await expect(page.getByTestId("locations")).toContainText("Track clips");

  // Shopping list: add, mark ordered, receive part of it into a new part, then the rest installed.
  await page.goto("/garage/parts/shopping");
  await page.getByRole("button", { name: "Add item" }).click();
  const add = page.getByRole("dialog", { name: "Add to shopping list" });
  await label(add, "Name").fill("Hyfax");
  await label(add, "Part number (optional)").fill("HX-100");
  await label(add, "Quantity").fill("4");
  await add.getByRole("button", { name: "Add to list" }).click();
  await expect(add).toBeHidden();
  await page.getByRole("button", { name: "Mark ordered" }).click();
  await expect(page.getByTestId("shopping-ordered")).toContainText("Hyfax");

  await page.getByTestId("shopping-ordered").getByRole("button", { name: "Receive" }).click();
  let receive = page.getByRole("dialog", { name: "Receive" });
  await label(receive, "Quantity received").fill("2");
  await expect(label(receive, "New part name")).toHaveValue("Hyfax");
  await label(receive, "Store at").selectOption({ label: "Cabinet" });
  await receive.getByRole("button", { name: "Receive" }).click();
  await expect(receive).toBeHidden();
  await expect(page.getByTestId("shopping-ordered")).toContainText("2 received, 2 to come");

  await page.getByTestId("shopping-ordered").getByRole("button", { name: "Receive" }).click();
  receive = page.getByRole("dialog", { name: "Receive" });
  await receive.getByText("Installed now", { exact: true }).click();
  await receive.getByRole("button", { name: "Receive" }).click();
  await expect(receive).toBeHidden();
  await expect(page.getByTestId("shopping-ordered")).toHaveCount(0);
  await page.getByText(/^Received and installed \(1\)/).click();
  await expect(page.getByTestId("shopping-received")).toContainText("Hyfax");

  // The new part has the received stock and the item's number.
  await openPart(page, "Hyfax");
  await expect(onHand(page)).toHaveText("2");
  await expect(page.getByTestId("part-number-list")).toContainText("HX-100");
});

test("shopping list for a snowmobile: parts on order, received into an existing part, installed", async ({ page }) => {
  await signUp(page, uniqueEmail("orders"));
  const sledId = await addSled(page, { make: "Ski-Doo", model: "Summit", year: "2023", odometer: "800" });
  const dialog = await quickAdd(page, { name: "Carbide runner", number: "CR-9", quantity: "1" });
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toBeHidden();

  // For a specific snowmobile, without a task or issue.
  await page.goto("/garage/parts/shopping");
  await page.getByRole("button", { name: "Add item" }).click();
  const add = page.getByRole("dialog", { name: "Add to shopping list" });
  await add.getByText("For a specific snowmobile", { exact: true }).click();
  await label(add, "Snowmobile").selectOption({ label: "Ski-Doo Summit" });
  await label(add, "Name").fill("Carbides");
  await label(add, "Part number (optional)").fill("cr 9");
  await label(add, "Quantity").fill("2");
  await add.getByRole("button", { name: "Add to list" }).click();
  await expect(add).toBeHidden();
  await expect(page.getByTestId("shopping-item-sled")).toContainText("Ski-Doo Summit");

  // Shown on the snowmobile page, My Snowmobiles and the Garage Board.
  await page.goto(`/garage/${sledId}`);
  const order = page.getByTestId("sled-order");
  await expect(order).toHaveAttribute("data-stage", "need_to_order");
  await expect(order).toContainText("2 × Carbides");
  await expect(order).toContainText("cr 9");
  await page.goto("/garage");
  await expect(page.getByTestId("sled-order")).toContainText("Need to order");
  await page.goto("/garage/board");
  await expect(page.getByTestId("garage-sled").getByTestId("sled-order")).toContainText("Carbides");

  // Ordered → On order; received as a new part: the number is already in the inventory.
  await page.getByTestId("sled-order").getByRole("link").click();
  await expect(page).toHaveURL(/\/garage\/parts\/shopping#item-/);
  await page.getByRole("button", { name: "Mark ordered" }).click();
  await expect(page.getByTestId("shopping-ordered")).toContainText("Carbides");
  await page.goto(`/garage/${sledId}`);
  await expect(page.getByTestId("sled-order")).toHaveAttribute("data-stage", "on_order");

  await page.goto("/garage/parts/shopping");
  await page.getByTestId("shopping-ordered").getByRole("button", { name: "Receive" }).click();
  const receive = page.getByRole("dialog", { name: "Receive" });
  await receive.getByRole("button", { name: "Receive" }).click();
  const warning = receive.getByTestId("duplicate-warning");
  await expect(warning).toContainText("Carbide runner");
  await warning.getByRole("button", { name: "Receive into this part" }).click();
  await receive.getByText("Used", { exact: true }).click();
  await receive.getByRole("button", { name: "Receive" }).click();
  await expect(receive).toBeHidden();
  await expect(page.getByTestId("shopping-awaiting")).toContainText("Carbides");

  // The existing part has the received Used stock (no new part).
  await openPart(page, "Carbide runner");
  await expect(onHand(page)).toHaveText("3");
  await expect(page.locator('[data-testid="part-condition"][data-condition="used"]')).toContainText("2");

  // Received, awaiting installation, until marked installed (here, on the snowmobile page).
  await page.goto(`/garage/${sledId}`);
  await expect(page.getByTestId("sled-order")).toHaveAttribute("data-stage", "awaiting_install");
  await page.getByTestId("sled-order").getByRole("button", { name: "Mark installed" }).click();
  await expect(page.getByTestId("sled-orders")).toHaveCount(0);
  await page.goto("/garage/parts/shopping");
  await page.getByText(/^Received and installed \(1\)/).click();
  await expect(page.getByTestId("shopping-received")).toContainText("installed");

  // Delete the part: its condition records go with it (one Recently Deleted row);
  // Restore brings them all back with their stock, which can still be used.
  await openPart(page, "Carbide runner");
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page).toHaveURL(/\/garage\/parts$/);
  await expect(page.getByText("0 parts")).toBeVisible();
  const deletedParts = page.getByTestId("inventory-recently-deleted");
  await deletedParts.locator("summary").click();
  await expect(deletedParts.locator("summary")).toHaveText(/Recently deleted \(1\)/);
  await page.goto(`/garage/${sledId}/service/new`);
  await expect(page.getByRole("button", { name: "Add from inventory" })).toHaveCount(0);

  await page.goto("/garage/parts");
  await deletedParts.locator("summary").click();
  await deletedParts.getByRole("button", { name: "Restore" }).click();
  await expect(page.getByText("1 part", { exact: true })).toBeVisible();
  await openPart(page, "Carbide runner");
  await expect(onHand(page)).toHaveText("3");
  const usedStock = page.locator('[data-testid="part-condition"][data-condition="used"]');
  await expect(usedStock).toContainText("2");
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  const remove = page.getByRole("dialog", { name: "Remove Stock" });
  await remove.getByText("Used (2)", { exact: true }).click();
  await remove.getByText("Installed", { exact: true }).click();
  await remove.getByRole("button", { name: "Remove Stock" }).click();
  await expect(remove).toBeHidden();
  await expect(onHand(page)).toHaveText("2");
  await expect(usedStock).toContainText("1");
});

test("service records: add from inventory, edit notice, delete with return, restore and deduct again", async ({ page }) => {
  await signUp(page, uniqueEmail("svcparts"));
  const sledId = await addSled(page, { make: "Polaris", model: "RMK", year: "2022", odometer: "1200" });
  const dialog = await quickAdd(page, { name: "Oil filter", number: "OF-1", quantity: "3" });
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toBeHidden();

  await page.goto(`/garage/${sledId}/service/new`);
  await label(page, "Title").fill("Oil change");
  await page.getByRole("button", { name: "Add from inventory" }).click();
  const picker = page.getByRole("dialog", { name: "Add from inventory" });
  await picker.getByTestId("inventory-picker").getByRole("button", { name: /Oil filter/ }).click();
  await expect(picker.getByTestId("inventory-sources").getByRole("radio").first()).toBeChecked();
  await label(picker, "Quantity").fill("2");
  await expect(label(picker, "Deduct from inventory")).toBeChecked();
  await picker.getByRole("button", { name: "Add part" }).click();
  await expect(page.getByTestId("inventory-line")).toContainText("will be deducted");
  await visible(page.getByRole("button", { name: "Save service" })).click();
  await expect(page).toHaveURL(new RegExp(`/garage/${sledId}\\?service=saved`), { timeout: 15_000 });

  await openPart(page, "Oil filter");
  await expect(onHand(page)).toHaveText("1");
  await expect(page.getByTestId("part-history")).toContainText("Oil change");

  // Editing shows that edits don't change stock.
  await page.goto(`/garage/${sledId}`);
  const record = page.locator("#service-history").getByTestId("service-record").first();
  await record.locator("summary").click();
  await record.getByRole("link", { name: /Edit/ }).click();
  await expect(page.getByTestId("inventory-edit-notice")).toBeVisible();

  // Delete: choose to return the parts.
  await page.goto(`/garage/${sledId}`);
  await record.locator("summary").click();
  await record.getByRole("button", { name: "Delete" }).click();
  const del = page.getByRole("dialog", { name: "Delete service record" });
  await del.getByText("Return the parts to inventory").click();
  await del.getByRole("button", { name: "Delete record" }).click();
  await expect(del).toBeHidden();
  await openPart(page, "Oil filter");
  await expect(onHand(page)).toHaveText("3");

  // Restore with "Deduct the parts again".
  await page.goto(`/garage/${sledId}`);
  const deleted = page.getByTestId("deleted-services");
  await deleted.locator("summary").click();
  await label(deleted, "Deduct the parts again").check();
  await deleted.getByRole("button", { name: "Restore" }).click();
  await expect(page.locator("#service-history").getByTestId("service-record")).toHaveCount(1);
  await openPart(page, "Oil filter");
  await expect(onHand(page)).toHaveText("1");

  // A used spare: listed after the regular stock; the line keeps its condition.
  await page.getByRole("button", { name: "Add", exact: true }).click();
  const stock = page.getByRole("dialog", { name: "Add Stock" });
  await stock.getByText("Used", { exact: true }).click();
  await stock.getByRole("button", { name: "Add Stock" }).click();
  await expect(stock).toBeHidden();
  await page.goto(`/garage/${sledId}/service/new`);
  await page.getByRole("button", { name: "Add from inventory" }).click();
  await picker.getByTestId("inventory-picker").getByRole("button", { name: /Oil filter/ }).click();
  const sources = picker.getByTestId("inventory-sources").locator("label");
  await expect(sources).toHaveCount(2);
  await expect(sources.first()).toContainText("Not set");
  await expect(sources.last()).toContainText("Used");
  await sources.last().click();
  await picker.getByRole("button", { name: "Add part" }).click();
  await expect(page.getByTestId("inventory-line")).toContainText("Used");
  await expect(page.getByRole("button", { name: "Remove part Oil filter (Used)" })).toBeVisible();
});

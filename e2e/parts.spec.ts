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
  await label(dialog, "Name").fill(part.name);
  if (part.number) await label(dialog, "Part number (optional)").fill(part.number);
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

  // The same number again (any form): add stock to the existing part instead.
  dialog = await quickAdd(page, { name: "Belt again", number: "4173-00391", quantity: "1", location: "Bin 3" });
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog.getByTestId("duplicate-warning")).toBeVisible();
  await dialog.getByRole("button", { name: "Add stock to this part" }).click();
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

  // Compact view is remembered.
  await page.keyboard.press("Escape");
  await page.getByText("Compact", { exact: true }).click();
  await expect(page.getByTestId("inventory-compact")).toBeVisible();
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
  await page.getByText(/^Received \(1\)/).click();
  await expect(page.getByTestId("shopping-received")).toContainText("Hyfax");

  // The new part has the received stock and the item's number.
  await openPart(page, "Hyfax");
  await expect(onHand(page)).toHaveText("2");
  await expect(page.getByTestId("part-number-list")).toContainText("HX-100");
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
});

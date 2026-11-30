import { expect, test, type Locator, type Page } from "@playwright/test";

import { NEEDS_SUPABASE, PASSWORD, addSled, hasSupabase, signOut, signUp, uniqueEmail } from "./helpers";

// Universal touchscreen keyboard (development plan, item 3): Garage Mode is a
// setting of the device, switched on from any page; one on-screen keyboard
// then serves every page and dialog, sign-in included.
test.skip(!hasSupabase, NEEDS_SUPABASE);

test.afterEach(async ({ page }, testInfo) => {
  if (testInfo.status === testInfo.expectedStatus) return;
  const text = await page
    .locator("body")
    .innerText()
    .catch(() => "(no body)");
  console.log(`[${testInfo.title}] url=${page.url()}\n${text.slice(0, 2000)}`);
});

const visible = (locator: Locator) => locator.filter({ visible: true });
const label = (scope: Page | Locator, text: string, exact = false) => visible(scope.getByLabel(text, { exact }));
const keyboard = (page: Page) => page.getByTestId("wall-keyboard");
const key = (page: Page, name: string) => keyboard(page).getByRole("button", { name, exact: true }).first();
const garageModeButton = (page: Page) => visible(page.getByRole("button", { name: /^Garage Mode/ }));

async function expectAboveKeyboard(page: Page, field: Locator) {
  const top = (await keyboard(page).boundingBox())!.y;
  const box = (await field.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(top + 1);
}

/**
 * Types text by tapping the on-screen keys: letters (Shift for a capital),
 * and the numbers-and-symbols page for the rest.
 */
async function tapText(page: Page, text: string) {
  for (const ch of text) {
    const mode = await keyboard(page).getAttribute("data-mode");
    const onLetters = (await keyboard(page).getByRole("button", { name: "Numbers and symbols", exact: true }).count()) > 0;
    // Keys on the letters page (the bottom row differs for email).
    const lettersPage = /[a-zA-Z ]/.test(ch) || (mode === "email" ? "@-_." : ",.").includes(ch);
    if (lettersPage && !onLetters) await key(page, "Letters").click();
    if (!lettersPage && onLetters) await key(page, "Numbers and symbols").click();
    if (/[A-Z]/.test(ch)) await key(page, "Shift").click();
    await key(page, ch === " " ? "Space" : ch).click();
  }
}

async function turnOnGarageMode(page: Page) {
  await garageModeButton(page).click();
  await expect(garageModeButton(page)).toHaveAttribute("aria-pressed", "true");
}

test("Garage Mode from any page: the keyboard on the snowmobile page, its dialogs, the service form and the library", async ({ page }) => {
  await signUp(page, uniqueEmail("gm-pages"));
  const sledId = await addSled(page, { make: "Polaris", model: "RMK", year: "2023", odometer: "1000", hours: "50", nickname: "Blue" });

  // Off by default: desktop and phone are unaffected.
  await expect(garageModeButton(page)).toHaveAttribute("aria-pressed", "false");
  await visible(page.getByRole("button", { name: "Update mileage / hours for Blue" })).click();
  let dialog = page.getByRole("dialog", { name: "Update mileage / hours" });
  await label(dialog, "Odometer (miles)").click();
  await expect(keyboard(page)).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close" }).click();

  // Switched on from the snowmobile page's header.
  await turnOnGarageMode(page);
  await visible(page.getByRole("button", { name: "Update mileage / hours for Blue" })).click();
  dialog = page.getByRole("dialog", { name: "Update mileage / hours" });
  const odometer = label(dialog, "Odometer (miles)");
  await odometer.click();
  await expect(keyboard(page)).toHaveAttribute("data-mode", "decimal");
  await expect(odometer).toHaveAttribute("inputmode", "none");
  for (const k of ["Select all", "1", "2", "5", "0"]) await key(page, k).click();
  await expect(odometer).toHaveValue("1250");
  await expectAboveKeyboard(page, odometer);
  // Date fields keep the browser's picker, without the system keyboard over it.
  await dialog.getByText("More options").click();
  const date = label(dialog, "Date", true);
  await date.click();
  await expect(keyboard(page)).toHaveCount(0);
  await expect(date).toHaveAttribute("inputmode", "none");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId("current-odometer")).toHaveText("1,250 mi");

  // A long dialog: Add to board, typed by touch.
  await visible(page.getByTestId("maintenance-board").getByRole("button", { name: "Add to board" }))
    .first()
    .click();
  dialog = page.getByRole("dialog", { name: "Add to board" });
  const task = label(dialog, "New task", true);
  await task.click();
  await expect(keyboard(page)).toHaveAttribute("data-mode", "text");
  await tapText(page, "Greae");
  // Cursor keys: back one, insert, then on.
  await key(page, "Cursor left").click();
  await tapText(page, "s");
  await expect(task).toHaveValue("Grease");
  const miles = label(dialog, "Every … miles", true);
  await miles.click();
  await expect(keyboard(page)).toHaveAttribute("data-mode", "decimal");
  await expect(keyboard(page)).not.toHaveAttribute("data-signed", "true");
  for (const k of ["5", "0", "0"]) await key(page, k).click();
  await expectAboveKeyboard(page, miles);
  await dialog.locator("details summary").click();
  const hoursThen = label(dialog, "Hours then");
  await hoursThen.click();
  await expectAboveKeyboard(page, hoursThen);
  await key(page, "Done").click();
  await expect(keyboard(page)).toHaveCount(0);
  await dialog.getByRole("button", { name: "Add to board" }).click();
  await expect(dialog).toBeHidden();
  await expect(visible(page.getByTestId("board-row")).filter({ hasText: "Grease" })).toBeVisible();

  // A long page: the full service record. The notes at the bottom stay above the keyboard.
  await page.goto(`/garage/${sledId}/service/new`);
  await expect(garageModeButton(page)).toHaveAttribute("aria-pressed", "true");
  const notes = label(page, "Notes (optional)");
  await notes.click();
  await expect(keyboard(page)).toHaveAttribute("data-mode", "text");
  await expectAboveKeyboard(page, notes);
  await tapText(page, "torque 20");
  await expect(notes).toHaveValue("torque 20");
  // Done, then the next field up the page (a person would scroll or tap Done first).
  await key(page, "Done").click();
  const labor = label(page, "Labor (optional)");
  await labor.click();
  await expect(keyboard(page)).toHaveAttribute("data-mode", "decimal");
  await expectAboveKeyboard(page, labor);

  // The library, and switching Garage Mode off from there.
  await page.goto("/garage/library");
  await label(page, "New task", true).click();
  await expect(keyboard(page)).toBeVisible();
  await key(page, "Done").click();
  await garageModeButton(page).click();
  await expect(garageModeButton(page)).toHaveAttribute("aria-pressed", "false");
  await label(page, "New task", true).click();
  await expect(keyboard(page)).toHaveCount(0);
});

test("keyboard tools: Select all, cursor keys, held Backspace, Hide and Show, physical keys", async ({ page }) => {
  await signUp(page, uniqueEmail("gm-tools"));
  await addSled(page, { make: "Ski-Doo", model: "Summit", year: "2024", odometer: "500", nickname: "Summit" });
  await turnOnGarageMode(page);
  await visible(page.getByTestId("maintenance-board").getByRole("button", { name: "Add to board" }))
    .first()
    .click();
  const dialog = page.getByRole("dialog", { name: "Add to board" });
  const task = label(dialog, "New task", true);
  await task.click();
  await tapText(page, "abcdefghijkl");
  await expect(task).toHaveValue("abcdefghijkl");

  // Backspace repeats while held.
  const backspace = key(page, "Backspace");
  await backspace.dispatchEvent("pointerdown");
  await page.waitForTimeout(1100);
  await backspace.dispatchEvent("pointerup");
  expect((await task.inputValue()).length).toBeLessThan(6);
  const settled = await task.inputValue();
  await page.waitForTimeout(400);
  await expect(task).toHaveValue(settled);

  // Select all, then type to replace.
  await tapText(page, "xyz");
  await key(page, "Select all").click();
  await tapText(page, "chain");
  await expect(task).toHaveValue("chain");
  await key(page, "Cursor left").click();
  await key(page, "Cursor left").click();
  await key(page, "Cursor right").click();
  await tapText(page, "x");
  await expect(task).toHaveValue("chaixn");

  // Hide keeps the field; Show keyboard brings it back; Done leaves the field.
  await key(page, "Hide keyboard").click();
  await expect(keyboard(page)).toHaveCount(0);
  await expect(task).toBeFocused();
  await page.getByTestId("show-keyboard").click();
  await expect(keyboard(page)).toBeVisible();
  // A physical keyboard types normally; the on-screen one steps aside and can come back.
  await page.keyboard.type("!");
  // It types at the cursor, like the on-screen keys.
  await expect(task).toHaveValue("chaix!n");
  await expect(keyboard(page)).toHaveCount(0);
  await page.getByTestId("show-keyboard").click();
  await key(page, "Done").click();
  await expect(keyboard(page)).toHaveCount(0);
  await expect(page.getByTestId("show-keyboard")).toHaveCount(0);
  await expect(task).not.toBeFocused();
  // Tapping the field again opens it.
  await task.click();
  await expect(keyboard(page)).toBeVisible();
});

test("signing in by touch, with nothing typed stored", async ({ page }) => {
  const email = uniqueEmail("gm-login");
  await signUp(page, email);
  await signOut(page);

  // Garage Mode can be switched on before signing in (it belongs to the device).
  await turnOnGarageMode(page);
  const emailField = label(page, "Email");
  await emailField.click();
  await expect(keyboard(page)).toHaveAttribute("data-mode", "email");
  await expectAboveKeyboard(page, emailField);
  await tapText(page, email);
  await expect(emailField).toHaveValue(email);
  const password = label(page, "Password", true);
  await password.click();
  await expect(keyboard(page)).toHaveAttribute("data-mode", "password");
  await expect(password).toHaveAttribute("type", "password");
  await tapText(page, PASSWORD);
  await expect(password).toHaveValue(PASSWORD);

  // Only the Garage Mode switch is stored on the device: nothing that was typed.
  const stored = await page.evaluate(() => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage), document.cookie]));
  expect(stored).not.toContain(PASSWORD);
  expect(stored).not.toContain(email);

  await key(page, "Done").click();
  await visible(page.getByRole("button", { name: "Sign in" })).click();
  await expect(page).toHaveURL(/\/garage$/);
  // Still on after signing in.
  await expect(garageModeButton(page)).toHaveAttribute("aria-pressed", "true");
});

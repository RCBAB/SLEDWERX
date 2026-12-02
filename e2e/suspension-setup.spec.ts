import { createClient } from "@supabase/supabase-js";
import { expect, test, type Locator, type Page } from "@playwright/test";

import { NEEDS_SUPABASE, PASSWORD, addSled, hasSupabase, shareSled, signIn, signUp, uniqueEmail } from "./helpers";

// Suspension setup management (development plan item 4, Migration 15): the
// initial setup draft (Save Progress / Finalize Initial Setup), deleting one
// Trail (choosing the next active one), deleting the whole setup, and
// Recently Deleted for Trails, drafts and setups. Needs the local Supabase stack.
test.skip(!hasSupabase, NEEDS_SUPABASE);

test.afterEach(async ({ page }, testInfo) => {
  if (testInfo.status === testInfo.expectedStatus) return;
  const text = await page
    .locator("body")
    .innerText()
    .catch(() => "(no body)");
  console.log(`[${testInfo.title}] url=${page.url()}\n${text.slice(0, 3000)}`);
});

const visible = (locator: Locator) => locator.filter({ visible: true });
const suspensionPage = (page: Page) => visible(page.getByTestId("suspension-page"));
const initialSetup = (page: Page) => suspensionPage(page).getByTestId("initial-setup");
const activeName = (page: Page) => suspensionPage(page).getByTestId("active-name");
const notice = (page: Page) => suspensionPage(page).getByTestId("suspension-notice");
const section = (page: Page, id: string) => suspensionPage(page).locator(`[data-section="${id}"]`);
const tuneInput = (page: Page, sectionId: string, name: string) => section(page, sectionId).getByRole("textbox", { name, exact: true });
const bar = (page: Page) => page.getByTestId("quick-tune-bar");
const config = (page: Page, n: number) =>
  suspensionPage(page).getByTestId("configuration-history").locator(`[data-testid="configuration"][data-number="${n}"]`);
const numbers = (page: Page) =>
  suspensionPage(page)
    .getByTestId("configuration-history")
    .getByTestId("configuration")
    .evaluateAll((els) => els.map((e) => e.getAttribute("data-number")));
const deletedItems = (page: Page) => suspensionPage(page).getByTestId("deleted-item");
const keyboard = (page: Page) => page.getByTestId("wall-keyboard");

const FRONT = "front-ski-shocks";
const BOTH = "Compression (Both ski shocks)";
const LIMITER = ["springs-limiter", "Limiter strap"] as const;

async function apiAs(email: string) {
  const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  await client.auth.signInWithPassword({ email, password: PASSWORD });
  return client;
}

/** Live Trails and drafts of a snowmobile, as stored. */
async function stored(email: string, sledId: string) {
  const api = await apiAs(email);
  const { data } = await api.from("suspension_revisions").select("config_number, is_draft").eq("sled_id", sledId).is("deleted_at", null);
  return {
    trails: (data ?? [])
      .filter((r) => !r.is_draft)
      .map((r) => r.config_number)
      .sort((a, b) => a! - b!),
    drafts: (data ?? []).filter((r) => r.is_draft).length,
  };
}

/** One Trail as stored: its values, equipment, note and number. */
async function trailRow(email: string, sledId: string, n: number) {
  const api = await apiAs(email);
  const { data } = await api
    .from("suspension_revisions")
    .select("id, setting_values, ski_model, carbide_length, note, config_number, deleted_at")
    .eq("sled_id", sledId)
    .eq("config_number", n)
    .single();
  return data;
}

async function newSled(page: Page, email: string, nickname = "Blue") {
  await signUp(page, email);
  const sledId = await addSled(page, { make: "Polaris", model: "RMK", year: "2022", odometer: "2000", hours: "150", nickname });
  await page.goto(`/garage/${sledId}/suspension?view=quick`);
  await suspensionPage(page).getByRole("button", { name: "Use suggested settings" }).click();
  await expect(tuneInput(page, FRONT, BOTH)).toBeVisible({ timeout: 15_000 });
  return sledId;
}

async function saveProgress(page: Page) {
  await bar(page).getByRole("button", { name: "Save Progress" }).click();
  await expect(bar(page)).toBeHidden({ timeout: 15_000 });
  await expect(initialSetup(page)).toHaveAttribute("data-draft", "true", { timeout: 15_000 });
}

async function finalize(page: Page) {
  await initialSetup(page).getByRole("button", { name: "Finalize Initial Setup…" }).click();
  const dialog = page.getByRole("dialog", { name: "Finalize Initial Setup" });
  await dialog.getByRole("button", { name: "Finalize as Trail 1" }).click();
  await expect(dialog).toBeHidden({ timeout: 15_000 });
  await expect(activeName(page)).toHaveText("Trail 1");
}

/** Save the next Trail from Quick Tune (after Trail 1 exists). */
async function adjust(page: Page, values: [string, string, string][]) {
  for (const [sectionId, name, value] of values) await tuneInput(page, sectionId, name).fill(value);
  await bar(page).getByRole("button", { name: "Save Adjustments" }).click();
  await expect(bar(page)).toBeHidden({ timeout: 15_000 });
}

/** A snowmobile with Trails 1-n (Trail n active). */
async function sledWithTrails(page: Page, email: string, n: number, nickname = "Blue") {
  const sledId = await newSled(page, email, nickname);
  await tuneInput(page, FRONT, BOTH).fill("10");
  await saveProgress(page);
  await finalize(page);
  for (let k = 2; k <= n; k++) {
    await adjust(page, [[FRONT, BOTH, String(10 + k)]]);
    await expect(activeName(page)).toHaveText(`Trail ${k}`);
  }
  return sledId;
}

test("initial setup: Save Progress keeps an unfinished draft across devices; nothing is numbered until it's finalized", async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);
  const email = uniqueEmail("setup-draft");
  const sledId = await newSled(page, email);

  // Before anything is saved: the initial setup, not started; Finalize needs a saved draft.
  await expect(initialSetup(page)).toBeVisible();
  await expect(initialSetup(page).getByTestId("initial-setup-status")).toHaveText("Not started");
  await expect(initialSetup(page).getByRole("button", { name: "Finalize Initial Setup…" })).toBeDisabled();
  await expect(activeName(page)).toHaveCount(0);

  // Session 1: an incomplete setup, with Save Progress (clearly not Save Adjustments).
  await tuneInput(page, FRONT, BOTH).fill("10");
  await expect(bar(page)).toContainText("saved to the initial setup (not a Trail yet)");
  await expect(bar(page).getByRole("button", { name: "Save Adjustments" })).toHaveCount(0);
  await bar(page).getByRole("textbox", { name: "Notes (optional)" }).fill("Front first");
  await saveProgress(page);
  await expect(notice(page)).toContainText("Progress saved. The initial setup isn't a Trail until you finalize it.");
  await expect(initialSetup(page).getByTestId("initial-setup-status")).toHaveText("In progress");
  await expect(initialSetup(page).getByTestId("initial-setup-note")).toHaveText("Front first");
  expect(await stored(email, sledId)).toEqual({ trails: [], drafts: 1 });
  await expect(suspensionPage(page).getByTestId("configuration-history")).toHaveCount(0);

  // Skis and carbides are saved with the draft (no Trail).
  await initialSetup(page).getByRole("button", { name: "Set skis and carbides for the initial setup" }).click();
  const equipment = page.getByRole("dialog", { name: "Skis & carbides" });
  await equipment.getByText("C&A Pro XPT", { exact: true }).click();
  await equipment.getByText('7.5"', { exact: true }).click();
  await equipment.getByRole("button", { name: "Save skis & carbides" }).click();
  await expect(equipment).toBeHidden({ timeout: 15_000 });
  await expect(initialSetup(page).getByTestId("equipment")).toHaveText('C&A Pro XPT · 7.5" carbides');
  expect(await stored(email, sledId)).toEqual({ trails: [], drafts: 1 });

  // The map and the snowmobile page don't create a Trail before the initial setup is finalized.
  await suspensionPage(page).getByRole("button", { name: "Suspension Map" }).click();
  await expect(suspensionPage(page).getByTestId("map-initial-setup")).toBeVisible();
  await expect(suspensionPage(page).getByRole("button", { name: /^Record adjustment/ })).toHaveCount(0);
  await suspensionPage(page).getByRole("button", { name: "Quick Tune" }).click();
  await page.goto(`/garage/${sledId}`);
  const summary = visible(page.getByTestId("suspension-summary"));
  await expect(summary.getByRole("button", { name: "Adjust suspension on Blue" })).toHaveCount(0);
  await expect(summary.getByRole("link", { name: "Open suspension tuning for Blue" })).toHaveText("Start initial setup");

  // The first device has the draft open while a second device continues it.
  await page.goto(`/garage/${sledId}/suspension?view=quick`);
  await expect(tuneInput(page, FRONT, BOTH)).toHaveValue("10");

  // Session 2, another device: the same draft, continued.
  const context = await browser.newContext();
  const other = await context.newPage();
  await other.goto("/login");
  await signIn(other, email);
  await expect(other).toHaveURL(/\/garage$/);
  await other.goto(`/garage/${sledId}/suspension?view=quick`);
  await expect(tuneInput(other, FRONT, BOTH)).toHaveValue("10");
  await expect(initialSetup(other).getByTestId("initial-setup-status")).toHaveText("In progress");
  await tuneInput(other, ...LIMITER).fill("3");
  await saveProgress(other);

  await context.close();

  // Back on the first device, whose copy is now out of date: refused, never overwritten.
  await tuneInput(page, "rear-track-shock", "Rebound").fill("6");
  await bar(page).getByRole("button", { name: "Save Progress" }).click();
  await expect(bar(page)).toContainText("The initial setup was changed elsewhere. Reload it and try again.", { timeout: 15_000 });
  await bar(page).getByRole("button", { name: "Discard Changes" }).click();
  await page.reload();
  await expect(tuneInput(page, ...LIMITER)).toHaveValue("3");
  await tuneInput(page, "rear-track-shock", "Rebound").fill("6");
  await saveProgress(page);
  await expect(initialSetup(page).getByTestId("initial-setup-progress")).toContainText("of");

  // Finalize: explicit confirmation, with what's blank; Keep editing changes nothing.
  await initialSetup(page).getByRole("button", { name: "Finalize Initial Setup…" }).click();
  const dialog = page.getByRole("dialog", { name: "Finalize Initial Setup" });
  await expect(dialog).toContainText("left blank");
  await expect(dialog).toContainText("becomes Trail 1 and the active configuration");
  await dialog.getByRole("button", { name: "Keep editing" }).click();
  await expect(dialog).toBeHidden();
  expect(await stored(email, sledId)).toEqual({ trails: [], drafts: 1 });
  await finalize(page);
  await expect(notice(page)).toContainText("Initial setup saved as Trail 1. It's the active configuration now.");
  expect(await stored(email, sledId)).toEqual({ trails: [1], drafts: 0 });
  await expect(suspensionPage(page).getByTestId("active-equipment").getByTestId("equipment")).toHaveText('C&A Pro XPT · 7.5" carbides');
  await expect(config(page, 1).getByTestId("configuration-note")).toHaveText("Front first");
  await expect(tuneInput(page, FRONT, BOTH)).toHaveValue("10");
  await expect(tuneInput(page, ...LIMITER)).toHaveValue("3");

  // From now on, Quick Tune saves Trails as before.
  await adjust(page, [[FRONT, BOTH, "11"]]);
  await expect(activeName(page)).toHaveText("Trail 2");
});

test("delete Trails: later Trails unchanged, the active Trail is replaced first, numbers never reused, restore keeps the active Trail", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const email = uniqueEmail("setup-trail");
  const sledId = await sledWithTrails(page, email, 3);

  // Trail 2 (not active): to Recently Deleted; Trail 3 is unchanged (as stored).
  const before = await trailRow(email, sledId, 3);
  await config(page, 2).getByRole("button", { name: "Delete Trail 2" }).click();
  let dialog = page.getByRole("dialog", { name: "Delete Trail 2" });
  await expect(dialog).toContainText("Other Trails don't change");
  await dialog.getByRole("button", { name: "Delete Trail 2" }).click();
  await expect(dialog).toBeHidden({ timeout: 15_000 });
  await expect(notice(page)).toContainText("Trail 2 moved to Recently Deleted.");
  // The notice shows as soon as the delete is saved; the list follows with the page refresh, so wait for it.
  await expect.poll(() => numbers(page)).toEqual(["3", "1"]);
  expect(await trailRow(email, sledId, 3)).toEqual(before);
  await expect(activeName(page)).toHaveText("Trail 3");

  // Trail 3 (active): choose which Trail becomes active (the newest remaining is preselected).
  await config(page, 3).getByRole("button", { name: "Delete Trail 3" }).click();
  dialog = page.getByRole("dialog", { name: "Delete Trail 3" });
  await expect(dialog).toContainText("Trail 3 is active. Which Trail becomes active?");
  await expect(dialog.getByRole("radio", { name: /Trail 1/ })).toBeChecked();
  await dialog.getByRole("button", { name: "Delete Trail 3" }).click();
  await expect(dialog).toBeHidden({ timeout: 15_000 });
  await expect(activeName(page)).toHaveText("Trail 1");
  await expect(tuneInput(page, FRONT, BOTH)).toHaveValue("10");

  // The last Trail can't be deleted on its own.
  await config(page, 1).getByRole("button", { name: "Delete Trail 1" }).click();
  dialog = page.getByRole("dialog", { name: "Delete Trail 1" });
  await expect(dialog.getByTestId("delete-trail-form")).toHaveAttribute("data-last", "true");
  await expect(dialog).toContainText("Trail 1 is the only Trail.");
  await expect(dialog.getByRole("button", { name: "Delete Trail 1" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close" }).first().click();

  // Numbers keep their gaps: the next Trail is Trail 4.
  await adjust(page, [[FRONT, BOTH, "14"]]);
  await expect(activeName(page)).toHaveText("Trail 4");

  // Recently Deleted: restoring Trail 2 brings it back without changing the active Trail.
  await expect(deletedItems(page).filter({ hasText: "Trail 2" })).toHaveAttribute("data-kind", "trail");
  await suspensionPage(page).getByRole("button", { name: "Restore Trail 2" }).click();
  await expect(config(page, 2)).toBeVisible({ timeout: 15_000 });
  await expect(activeName(page)).toHaveText("Trail 4");
  expect(await stored(email, sledId)).toEqual({ trails: [1, 2, 4], drafts: 0 });
});

test("delete the whole setup: settings and skis kept, a new initial setup starts at Trail 1; the old one can't come back beside it", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const email = uniqueEmail("setup-whole");
  const sledId = await sledWithTrails(page, email, 2);
  const settingsCount = await suspensionPage(page).locator("summary", { hasText: "Customize settings" }).innerText();

  await suspensionPage(page).getByRole("button", { name: "Delete suspension setup…" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete suspension setup" });
  await expect(dialog.getByTestId("delete-setup-removes")).toContainText("2 Trails");
  await expect(dialog.getByTestId("delete-setup-keeps")).toContainText("The settings list");
  await dialog.getByRole("button", { name: "Keep the setup" }).click();
  await expect(dialog).toBeHidden();
  expect(await stored(email, sledId)).toEqual({ trails: [1, 2], drafts: 0 });

  await suspensionPage(page).getByRole("button", { name: "Delete suspension setup…" }).click();
  await dialog.getByRole("button", { name: "Delete suspension setup" }).click();
  await expect(dialog).toBeHidden({ timeout: 15_000 });
  await expect(notice(page)).toContainText("The suspension setup moved to Recently Deleted.");
  await expect(initialSetup(page)).toBeVisible();
  await expect(suspensionPage(page).locator("summary", { hasText: "Customize settings" })).toHaveText(settingsCount);
  expect(await stored(email, sledId)).toEqual({ trails: [], drafts: 0 });
  const oldSetup = deletedItems(page).filter({ hasText: "Suspension setup" });
  await expect(oldSetup).toContainText("2 Trails (1–2) · whole setup");

  // A new initial setup starts again at Trail 1.
  await tuneInput(page, FRONT, BOTH).fill("9");
  await saveProgress(page);
  // The old setup can't come back beside the new draft.
  await suspensionPage(page).getByRole("button", { name: "Restore Suspension setup" }).click();
  await expect(suspensionPage(page).getByText(/newer suspension setup|Finish or discard the initial setup/)).toBeVisible({
    timeout: 15_000,
  });
  await finalize(page);
  expect(await stored(email, sledId)).toEqual({ trails: [1], drafts: 0 });
  await expect(tuneInput(page, FRONT, BOTH)).toHaveValue("9");
});

test("discard and restore the initial setup draft; mechanics can't delete; Garage Mode keyboard works in the initial setup", async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);
  const ownerEmail = uniqueEmail("setup-own");
  const mechanicEmail = uniqueEmail("setup-mech");
  const sledId = await newSled(page, ownerEmail, "Riot");

  // Garage Mode: the on-screen keyboard types into the initial setup.
  await visible(page.getByRole("button", { name: /^Garage Mode/ })).click();
  await tuneInput(page, ...LIMITER).click();
  await expect(keyboard(page)).toBeVisible();
  await keyboard(page).getByRole("button", { name: "4", exact: true }).first().click();
  await expect(tuneInput(page, ...LIMITER)).toHaveValue("4");
  await keyboard(page).getByRole("button", { name: "Done", exact: true }).first().click();
  await saveProgress(page);
  await visible(page.getByRole("button", { name: /^Garage Mode/ })).click();

  // Discard: the draft goes to Recently Deleted and can be restored (no Trails yet).
  await initialSetup(page).getByRole("button", { name: "Discard initial setup…" }).click();
  const discard = page.getByRole("dialog", { name: "Discard initial setup" });
  await discard.getByRole("button", { name: "Discard initial setup" }).click();
  await expect(discard).toBeHidden({ timeout: 15_000 });
  await expect(initialSetup(page).getByTestId("initial-setup-status")).toHaveText("Not started");
  await expect(deletedItems(page).filter({ hasText: "Initial setup" })).toHaveAttribute("data-kind", "draft");
  await suspensionPage(page).getByRole("button", { name: "Restore Initial setup" }).click();
  await expect(initialSetup(page).getByTestId("initial-setup-status")).toHaveText("In progress", { timeout: 15_000 });
  await expect(tuneInput(page, ...LIMITER)).toHaveValue("4");
  await finalize(page);

  // A mechanic adjusts but can't delete Trails or the setup, or discard.
  const context = await browser.newContext();
  const mechanic = await context.newPage();
  await signUp(mechanic, mechanicEmail);
  await shareSled(ownerEmail, sledId, mechanicEmail, "mechanic");
  await mechanic.goto(`/garage/${sledId}/suspension?view=quick`);
  await expect(activeName(mechanic)).toHaveText("Trail 1");
  await expect(config(mechanic, 1).getByRole("button", { name: "Delete Trail 1" })).toHaveCount(0);
  await expect(suspensionPage(mechanic).getByRole("button", { name: "Delete suspension setup…" })).toHaveCount(0);
  await context.close();
});

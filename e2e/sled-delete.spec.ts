import { createClient } from "@supabase/supabase-js";
import { expect, test, type Locator, type Page } from "@playwright/test";

import { NEEDS_SUPABASE, PASSWORD, addSled, hasSupabase, shareSled, signUp, uniqueEmail } from "./helpers";

// Deleting and restoring a whole snowmobile (Recently Deleted, Migration 1):
// owner only, from Edit details; restored from My Snowmobiles with all its
// history. Needs the local Supabase stack.
test.skip(!hasSupabase, NEEDS_SUPABASE);

test.afterEach(async ({ page }, testInfo) => {
  if (testInfo.status === testInfo.expectedStatus) return;
  const text = await page
    .locator("body")
    .innerText()
    .catch(() => "(no body)");
  console.log(`[${testInfo.title}] url=${page.url()}\n${text.slice(0, 2500)}`);
});

const visible = (locator: Locator) => locator.filter({ visible: true });
const confirmDialog = (page: Page) => page.getByRole("dialog", { name: "Delete snowmobile?" });

/** What the snowmobile has, read as its owner straight from the database. */
async function history(email: string, sledId: string) {
  const api = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  await api.auth.signInWithPassword({ email, password: PASSWORD });
  const [{ data: sled }, { data: readings }] = await Promise.all([
    api.from("sleds").select("deleted_at, photo_path, photo_zoom").eq("id", sledId).single(),
    api.from("sled_readings").select("id, odometer_mi, deleted_at").eq("sled_id", sledId).order("id"),
  ]);
  return {
    deleted: Boolean(sled?.deleted_at),
    photo: sled?.photo_path ?? null,
    readings: JSON.stringify((readings ?? []).map((r) => [r.id, Number(r.odometer_mi), r.deleted_at])),
  };
}

test("owner deletes a snowmobile from Edit details and restores it from My Snowmobiles, with its history", async ({ page }) => {
  const email = uniqueEmail("sled-delete");
  await signUp(page, email);
  const sledId = await addSled(page, { make: "Polaris", model: "RMK", year: "2024", odometer: "1200", nickname: "Gone Soon" }, true);
  await addSled(page, { make: "Ski-Doo", model: "Summit", year: "2023", odometer: "50", nickname: "Stays" });
  const before = await history(email, sledId);
  expect(before.deleted).toBe(false);
  expect(before.photo).not.toBeNull();

  // Edit details: the section and its button are at the bottom; Cancel changes nothing.
  await page.goto(`/garage/${sledId}/edit`);
  await page.waitForLoadState("networkidle");
  const button = page.getByRole("button", { name: "Delete snowmobile" });
  await button.click();
  await expect(confirmDialog(page)).toBeVisible();
  await expect(confirmDialog(page)).toContainText("Nothing is erased");
  await expect(confirmDialog(page)).toContainText("restore it from the Recently deleted section of My Snowmobiles for 30 days");
  await expect(confirmDialog(page)).toContainText("loses access right away");
  await confirmDialog(page).getByRole("button", { name: "Cancel" }).click();
  await expect(confirmDialog(page)).toBeHidden();
  expect((await history(email, sledId)).deleted).toBe(false);

  // Delete.
  await button.click();
  await confirmDialog(page).getByRole("button", { name: "Delete snowmobile" }).click();
  await expect(page).toHaveURL(new RegExp(`/garage\\?deleted=${sledId}$`), { timeout: 15_000 });
  await expect(visible(page.getByText("Gone Soon moved to Recently Deleted, with all its history."))).toBeVisible();
  await expect(visible(page.getByTestId("sled-card")).filter({ hasText: "Gone Soon" })).toHaveCount(0);
  await expect(visible(page.getByTestId("sled-card")).filter({ hasText: "Stays" })).toHaveCount(1);
  const row = page.getByTestId("deleted-sled").filter({ hasText: "Gone Soon" });
  await expect(row).toContainText("2024 Polaris RMK");
  await expect(row).toContainText("30 days left to restore");
  const deleted = await history(email, sledId);
  expect(deleted.deleted).toBe(true);
  // Nothing else changed: the readings (mileage history) and the photo are kept as they were.
  expect(deleted.readings).toBe(before.readings);
  expect(deleted.photo).toBe(before.photo);

  // Gone from every active view: the Garage Board, the Wall Display and its own pages.
  await page.goto("/garage/board");
  await expect(visible(page.getByTestId("garage-sled")).filter({ hasText: "Stays" })).toHaveCount(1);
  await expect(visible(page.getByTestId("garage-sled")).filter({ hasText: "Gone Soon" })).toHaveCount(0);
  await visible(page.getByRole("button", { name: "Wall display" })).click();
  await expect(visible(page.getByTestId("garage-board"))).toHaveAttribute("data-wall", "on");
  await expect(visible(page.getByTestId("garage-sled")).filter({ hasText: "Gone Soon" })).toHaveCount(0);
  await page.goto(`/garage/${sledId}`);
  await expect(page.getByRole("heading", { name: "Snowmobile not found" })).toBeVisible();

  // Restore: back in My Snowmobiles with everything it had.
  await page.goto("/garage");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Restore Gone Soon" }).click();
  await expect(page).toHaveURL(new RegExp(`/garage\\?restored=${sledId}$`), { timeout: 15_000 });
  await expect(visible(page.getByText("Gone Soon is back, with all its history."))).toBeVisible();
  await expect(visible(page.getByTestId("sled-card")).filter({ hasText: "Gone Soon" })).toHaveCount(1);
  await expect(page.getByTestId("recently-deleted")).toHaveCount(0);
  const restored = await history(email, sledId);
  expect(restored).toEqual(before);
  await page.goto(`/garage/${sledId}`);
  await expect(visible(page.getByRole("img", { name: "Gone Soon" }))).toBeVisible();
});

test("only the owner can delete: editors don't see the button; shared users never see Recently deleted", async ({ page, browser }) => {
  const ownerEmail = uniqueEmail("sled-del-own");
  await signUp(page, ownerEmail);
  const sledId = await addSled(page, { make: "Arctic Cat", model: "Riot", year: "2022", odometer: "300", nickname: "Shared Riot" });
  await page.goto(`/garage/${sledId}/edit`);
  await expect(page.getByRole("button", { name: "Delete snowmobile" })).toBeVisible();

  const context = await browser.newContext();
  const editor = await context.newPage();
  const editorEmail = uniqueEmail("sled-del-ed");
  await signUp(editor, editorEmail);
  await shareSled(ownerEmail, sledId, editorEmail, "editor");
  await editor.goto(`/garage/${sledId}/edit`);
  await expect(editor.getByRole("heading", { name: "Edit details" })).toBeVisible();
  await expect(editor.getByRole("button", { name: "Delete snowmobile" })).toHaveCount(0);

  // The owner deletes it: the editor loses it at once and has nothing to restore.
  await page.getByRole("button", { name: "Delete snowmobile" }).click();
  await confirmDialog(page).getByRole("button", { name: "Delete snowmobile" }).click();
  await expect(page).toHaveURL(/\/garage\?deleted=/, { timeout: 15_000 });
  await editor.goto("/garage");
  await expect(visible(editor.getByTestId("sled-card")).filter({ hasText: "Shared Riot" })).toHaveCount(0);
  await expect(editor.getByTestId("recently-deleted")).toHaveCount(0);
  await editor.goto(`/garage/${sledId}`);
  await expect(editor.getByRole("heading", { name: "Snowmobile not found" })).toBeVisible();
  await context.close();
});

test("Garage Mode touchscreen: large Delete, Cancel and Restore buttons", async ({ page }) => {
  await signUp(page, uniqueEmail("sled-del-touch"));
  const sledId = await addSled(page, { make: "Ski-Doo", model: "Freeride", year: "2024", odometer: "10", nickname: "Touch Delete" });
  await visible(page.getByRole("button", { name: /^Garage Mode/ })).click();
  await page.goto(`/garage/${sledId}/edit`);
  await page.waitForLoadState("networkidle");
  const big = async (locator: Locator) => {
    const box = (await locator.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);
  };
  await big(page.getByRole("button", { name: "Delete snowmobile" }));
  await page.getByRole("button", { name: "Delete snowmobile" }).click();
  await big(confirmDialog(page).getByRole("button", { name: "Cancel" }));
  await big(confirmDialog(page).getByRole("button", { name: "Delete snowmobile" }));
  await confirmDialog(page).getByRole("button", { name: "Delete snowmobile" }).click();
  await expect(page).toHaveURL(/\/garage\?deleted=/, { timeout: 15_000 });
  await big(page.getByRole("button", { name: "Restore Touch Delete" }));
});

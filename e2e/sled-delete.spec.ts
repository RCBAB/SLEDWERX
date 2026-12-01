import { execFileSync } from "node:child_process";

import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";

import { NEEDS_SUPABASE, PASSWORD, addSled, hasSupabase, shareSled, signUp, uniqueEmail } from "./helpers";

// Deleting and restoring a whole snowmobile (Recently Deleted, Migration 1):
// owner only, from Edit details; restored from My Snowmobiles with all its
// history. Needs the local Supabase stack, and E2E_PSQL (the throwaway CI
// database) to add history as the owner and to age a deletion past 30 days.
const PSQL = process.env.E2E_PSQL;
test.skip(!hasSupabase || !PSQL, `${NEEDS_SUPABASE} (and E2E_PSQL to set up history)`);

test.afterEach(async ({ page }, testInfo) => {
  if (testInfo.status === testInfo.expectedStatus) return;
  const text = await page
    .locator("body")
    .innerText()
    .catch(() => "(no body)");
  console.log(`[${testInfo.title}] url=${page.url()}\n${text.slice(0, 2500)}`);
});

function sql(query: string): string {
  return execFileSync("sh", ["-c", `${PSQL} -X -q -v ON_ERROR_STOP=1 -tA`], { input: query, encoding: "utf8" }).trim();
}

/** Runs statements as the signed-in user (Row Level Security and every trigger apply, as in the app). */
function asUser(email: string, statements: string) {
  return sql(`begin;
select set_config('request.jwt.claims', json_build_object('sub', (select id from auth.users where email = '${email}'), 'role', 'authenticated')::text, true);
set local role authenticated;
${statements}
commit;`);
}

/** The owner's history on the snowmobile: maintenance, mileage, suspension, issues, photo and framing. */
function addHistory(email: string, sledId: string) {
  asUser(
    email,
    `insert into public.sled_readings (sled_id, read_on, odometer_mi) values ('${sledId}', current_date, 1250);
select public.save_maintenance_entry(gen_random_uuid(), '${sledId}', current_date, 'Oil change', null, null, null, null, true, null, '[]'::jsonb, '[]'::jsonb, null);
insert into public.sled_issues (sled_id, title) values ('${sledId}', 'Track clip'), ('${sledId}', 'Old note');
update public.sled_issues set deleted_at = now() where sled_id = '${sledId}' and title = 'Old note';
insert into public.suspension_settings (sled_id, name, zone) values ('${sledId}', 'Front spring preload', 'front_general');
update public.sleds set photo_zoom = 0.62, photo_focus_x = 30, photo_focus_y = 70, version = (select version from public.sleds where id = '${sledId}') where id = '${sledId}';`,
  );
}

/**
 * Everything the snowmobile has, in every table that belongs to it (all rows,
 * deleted ones included), plus its own details, photo and framing.
 */
function fingerprint(sledId: string): { counts: string; hash: string } {
  const tables = sql(`select string_agg(table_name, ',' order by table_name collate "C") from information_schema.columns
    where table_schema = 'public' and column_name = 'sled_id' and table_name not in ('audit_log', 'sled_shares', 'sled_invitations')
      and table_name in (select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE')`).split(
    ",",
  );
  const parts = tables.map(
    (t) =>
      `select '${t}' as t, count(*) as n, coalesce(md5(string_agg(to_jsonb(x)::text, ',' order by to_jsonb(x)::text collate "C")), '-') as h from public.${t} x where x.sled_id = '${sledId}'`,
  );
  const rows = sql(
    `${parts.join(" union all ")} union all select 'sleds', 1, md5((to_jsonb(s) - 'deleted_at' - 'deleted_by' - 'version' - 'updated_at' - 'updated_by')::text) from public.sleds s where s.id = '${sledId}' order by 1`,
  );
  return {
    counts: rows
      .split("\n")
      .map((r) => r.split("|").slice(0, 2).join(":"))
      .join(" "),
    hash: rows,
  };
}

const visible = (locator: Locator) => locator.filter({ visible: true });
const confirmDialog = (page: Page) => page.getByRole("dialog", { name: "Delete snowmobile?" });

async function deleteFromEditDetails(page: Page, sledId: string) {
  await page.goto(`/garage/${sledId}/edit`);
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Delete snowmobile" }).click();
  await confirmDialog(page).getByRole("button", { name: "Delete snowmobile" }).click();
  await expect(page).toHaveURL(new RegExp(`/garage\\?deleted=${sledId}$`), { timeout: 15_000 });
}

async function signedInPage(browser: Browser, email: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signUp(page, email);
  return { context, page };
}

/** The photo's CSS on a card (its saved framing). */
async function drawn(img: Locator) {
  return img.evaluate((el: HTMLImageElement) => `${el.style.objectFit}|${el.style.objectPosition}|${el.style.transform || "none"}`);
}

test("owner deletes from Edit details and restores from My Snowmobiles: gone from every view, back with its whole history", async ({
  page,
  browser,
}) => {
  const email = uniqueEmail("sled-delete");
  await signUp(page, email);
  const sledId = await addSled(page, { make: "Polaris", model: "RMK", year: "2024", odometer: "1200", nickname: "Gone Soon" }, true);
  await addSled(page, { make: "Ski-Doo", model: "Summit", year: "2023", odometer: "50", nickname: "Stays" });
  addHistory(email, sledId);
  const editorEmail = uniqueEmail("sled-del-shared");
  const editor = await signedInPage(browser, editorEmail);
  await shareSled(email, sledId, editorEmail, "editor");
  const before = fingerprint(sledId);
  // Every kind of history is there: readings, the logbook entry, both issues (one deleted), the suspension setting.
  expect(before.counts).toContain("sled_readings:2");
  expect(before.counts).toContain("maintenance_entries:1");
  expect(before.counts).toContain("sled_issues:2");
  expect(before.counts).toContain("suspension_settings:1");
  await page.goto("/garage");
  const cardPhoto = visible(page.getByTestId("sled-card")).getByRole("img", { name: "Gone Soon" });
  await expect.poll(() => drawn(cardPhoto)).toContain("translate(-30%, -70%)");
  const framing = await drawn(cardPhoto);

  // Edit details: a separate section below the form; the dialog names the exact snowmobile; Cancel changes nothing.
  await page.goto(`/garage/${sledId}/edit`);
  await page.waitForLoadState("networkidle");
  const button = page.getByRole("button", { name: "Delete snowmobile" });
  const saveBox = (await page.getByRole("button", { name: "Save changes" }).boundingBox())!;
  expect((await button.boundingBox())!.y).toBeGreaterThan(saveBox.y + saveBox.height + 40);
  await button.click();
  await expect(confirmDialog(page)).toContainText("The 2024 Polaris RMK “Gone Soon” moves to Recently Deleted");
  await expect(confirmDialog(page)).toContainText("Nothing is erased");
  await expect(confirmDialog(page)).toContainText("After that it can no longer be restored.");
  await expect(confirmDialog(page)).toContainText("loses access right away");
  await confirmDialog(page).getByRole("button", { name: "Cancel" }).click();
  await expect(confirmDialog(page)).toBeHidden();
  expect(sql(`select deleted_at is null from public.sleds where id = '${sledId}'`)).toBe("t");

  // Delete: back to My Snowmobiles with a confirmation; Recently Deleted is open on it.
  await button.click();
  await confirmDialog(page).getByRole("button", { name: "Delete snowmobile" }).click();
  await expect(page).toHaveURL(new RegExp(`/garage\\?deleted=${sledId}$`), { timeout: 15_000 });
  await expect(visible(page.getByText("The 2024 Polaris RMK “Gone Soon” moved to Recently Deleted, with all its history."))).toBeVisible();
  await expect(visible(page.getByTestId("sled-card")).filter({ hasText: "Gone Soon" })).toHaveCount(0);
  await expect(visible(page.getByTestId("sled-card")).filter({ hasText: "Stays" })).toHaveCount(1);
  const recent = page.getByTestId("recently-deleted");
  await expect(recent).toHaveAttribute("open", "");
  const row = recent.getByTestId("deleted-sled").filter({ hasText: "Gone Soon" });
  await expect(row).toContainText("2024 Polaris RMK “Gone Soon”");
  await expect(row).toContainText(/Deleted [A-Z][a-z]{2} \d{1,2}, \d{4}/);
  await expect(row).toContainText("30 days left to restore");
  await expect(row.getByRole("img", { name: "Gone Soon" })).toBeVisible();
  // Nothing was erased or changed; shared access is suspended.
  expect(fingerprint(sledId).hash).toBe(before.hash);
  expect(sql(`select count(*) from public.sled_shares where sled_id = '${sledId}' and suspended_at is not null`)).toBe("1");

  // Gone from every active view: the Garage Board, the Wall Display, its own page, and the shared user's garage.
  await page.goto("/garage/board");
  await expect(visible(page.getByTestId("garage-sled")).filter({ hasText: "Stays" })).toHaveCount(1);
  await expect(visible(page.getByTestId("garage-sled")).filter({ hasText: "Gone Soon" })).toHaveCount(0);
  await visible(page.getByRole("button", { name: "Wall display" })).click();
  await expect(visible(page.getByTestId("garage-board"))).toHaveAttribute("data-wall", "on");
  await expect(visible(page.getByTestId("garage-sled")).filter({ hasText: "Gone Soon" })).toHaveCount(0);
  await page.goto(`/garage/${sledId}`);
  await expect(page.getByRole("heading", { name: "Snowmobile not found" })).toBeVisible();
  await editor.page.goto("/garage");
  await expect(visible(editor.page.getByTestId("sled-card")).filter({ hasText: "Gone Soon" })).toHaveCount(0);
  await expect(editor.page.getByTestId("recently-deleted")).toHaveCount(0);

  // Restore: back everywhere, with exactly what it had.
  await page.goto("/garage");
  await page.waitForLoadState("networkidle");
  await page.getByTestId("recently-deleted").locator("summary").click();
  await page.getByRole("button", { name: "Restore Gone Soon" }).click();
  await expect(page).toHaveURL(new RegExp(`/garage\\?restored=${sledId}$`), { timeout: 15_000 });
  await expect(visible(page.getByText("The 2024 Polaris RMK “Gone Soon” is back, with all its history."))).toBeVisible();
  await expect(page.getByTestId("recently-deleted")).toHaveCount(0);
  expect(fingerprint(sledId).hash).toBe(before.hash);
  // The issue deleted on its own before stays deleted.
  expect(sql(`select deleted_at is not null from public.sled_issues where sled_id = '${sledId}' and title = 'Old note'`)).toBe("t");
  // The saved photo framing is the same on My Snowmobiles, the Garage Board and the snowmobile page.
  await expect.poll(() => drawn(visible(page.getByTestId("sled-card")).getByRole("img", { name: "Gone Soon" }))).toBe(framing);
  await page.goto("/garage/board");
  await expect.poll(() => drawn(visible(page.getByTestId("garage-sled")).getByRole("img", { name: "Gone Soon" }))).toBe(framing);
  await page.goto(`/garage/${sledId}`);
  await expect.poll(() => drawn(visible(page.getByRole("img", { name: "Gone Soon" })))).toBe(framing);
  // Shared access stays suspended: the editor still doesn't see it.
  expect(sql(`select count(*) from public.sled_shares where sled_id = '${sledId}' and suspended_at is not null`)).toBe("1");
  await editor.page.goto("/garage");
  await expect(visible(editor.page.getByTestId("sled-card")).filter({ hasText: "Gone Soon" })).toHaveCount(0);
  await editor.context.close();
});

test("only the owner can delete or restore: editors see no button and are refused; others can't open Edit details", async ({
  page,
  browser,
}) => {
  const ownerEmail = uniqueEmail("sled-del-own");
  await signUp(page, ownerEmail);
  const sledId = await addSled(page, { make: "Arctic Cat", model: "Riot", year: "2022", odometer: "300", nickname: "Shared Riot" });

  const editorEmail = uniqueEmail("sled-del-ed");
  const editor = await signedInPage(browser, editorEmail);
  await shareSled(ownerEmail, sledId, editorEmail, "editor");
  await editor.page.goto(`/garage/${sledId}/edit`);
  await expect(editor.page.getByRole("heading", { name: "Edit details" })).toBeVisible();
  await expect(editor.page.getByRole("button", { name: "Delete snowmobile" })).toHaveCount(0);
  // Even straight through the API, the database refuses an editor.
  const api = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  await api.auth.signInWithPassword({ email: editorEmail, password: PASSWORD });
  const { error } = await api.from("sleds").update({ deleted_at: new Date().toISOString() }).eq("id", sledId);
  expect(error?.message).toBe("Only the owner can delete or restore a snowmobile.");
  await editor.context.close();

  for (const role of ["mechanic", "viewer"] as const) {
    const email = uniqueEmail(`sled-del-${role}`);
    const other = await signedInPage(browser, email);
    await shareSled(ownerEmail, sledId, email, role);
    await other.page.goto(`/garage/${sledId}/edit`);
    await expect(other.page).toHaveURL(new RegExp(`/garage/${sledId}$`));
    await expect(other.page.getByRole("button", { name: "Delete snowmobile" })).toHaveCount(0);
    await other.context.close();
  }

  // Once deleted, nobody but the owner can restore it (it isn't even visible to them).
  await deleteFromEditDetails(page, sledId);
  const { data, error: restoreError } = await api.from("sleds").update({ deleted_at: null }).eq("id", sledId).select("id");
  expect(restoreError === null && (data ?? []).length === 0).toBe(true);
  expect(sql(`select deleted_at is not null from public.sleds where id = '${sledId}'`)).toBe("t");
});

test("a stale page can't delete or restore: the version check refuses and nothing changes", async ({ page }) => {
  const email = uniqueEmail("sled-del-stale");
  await signUp(page, email);
  const sledId = await addSled(page, { make: "Polaris", model: "Khaos", year: "2025", odometer: "20", nickname: "Stale" });

  // Delete from an Edit details page loaded before the snowmobile changed elsewhere.
  await page.goto(`/garage/${sledId}/edit`);
  await page.waitForLoadState("networkidle");
  asUser(
    email,
    `update public.sleds set notes = 'Changed on another device', version = (select version from public.sleds where id = '${sledId}') where id = '${sledId}';`,
  );
  await page.getByRole("button", { name: "Delete snowmobile" }).click();
  await confirmDialog(page).getByRole("button", { name: "Delete snowmobile" }).click();
  await expect(confirmDialog(page)).toContainText("This snowmobile was changed somewhere else. Reload the page and try again.");
  expect(sql(`select deleted_at is null from public.sleds where id = '${sledId}'`)).toBe("t");

  // Restore from a My Snowmobiles page loaded before it was restored on another device.
  await deleteFromEditDetails(page, sledId);
  asUser(
    email,
    `update public.sleds set deleted_at = null, version = (select version from public.sleds where id = '${sledId}') where id = '${sledId}';`,
  );
  await page.getByRole("button", { name: "Restore Stale" }).click();
  await expect(page.getByTestId("deleted-sled").filter({ hasText: "Stale" })).toContainText(
    "This snowmobile was changed somewhere else. Reload the page and try again.",
  );
});

test("after 30 days a snowmobile can no longer be restored, even though nothing is erased", async ({ page }) => {
  const email = uniqueEmail("sled-del-old");
  await signUp(page, email);
  const sledId = await addSled(page, { make: "Ski-Doo", model: "Renegade", year: "2021", odometer: "4000", nickname: "Long Gone" }, true);
  await deleteFromEditDetails(page, sledId);
  // Deleted 31 days ago (the throwaway test database only; triggers are bypassed to age it).
  sql(`set session_replication_role = replica; update public.sleds set deleted_at = now() - interval '31 days' where id = '${sledId}';`);

  await page.goto("/garage");
  const row = page.getByTestId("recently-deleted").getByTestId("deleted-sled").filter({ hasText: "Long Gone" });
  await page.getByTestId("recently-deleted").locator("summary").click();
  await expect(row).toContainText("Can no longer be restored: the 30-day recovery period ended");
  await expect(row.getByRole("button", { name: /Restore/ })).toHaveCount(0);
  // The database refuses it too, and the snowmobile is still there (cleanup is off).
  const { error } = await (async () => {
    const api = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    await api.auth.signInWithPassword({ email, password: PASSWORD });
    return api.from("sleds").update({ deleted_at: null }).eq("id", sledId);
  })();
  expect(error?.message).toBe("This snowmobile is past the 30-day recovery period.");
  expect(sql(`select count(*) from public.sleds where id = '${sledId}' and photo_path is not null`)).toBe("1");
});

test("Garage Mode touchscreen: large Delete, Cancel, Recently Deleted and Restore targets, all by touch", async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  await signUp(page, uniqueEmail("sled-del-touch"));
  const sledId = await addSled(page, { make: "Ski-Doo", model: "Freeride", year: "2024", odometer: "10", nickname: "Touch Delete" });
  await visible(page.getByRole("button", { name: /^Garage Mode/ })).tap();
  await page.goto(`/garage/${sledId}/edit`);
  await page.waitForLoadState("networkidle");
  const big = async (locator: Locator) => {
    const box = (await locator.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);
  };
  await big(page.getByRole("button", { name: "Delete snowmobile" }));
  await page.getByRole("button", { name: "Delete snowmobile" }).tap();
  await big(confirmDialog(page).getByRole("button", { name: "Cancel" }));
  await big(confirmDialog(page).getByRole("button", { name: "Delete snowmobile" }));
  await confirmDialog(page).getByRole("button", { name: "Delete snowmobile" }).tap();
  await expect(page).toHaveURL(/\/garage\?deleted=/, { timeout: 15_000 });
  const summary = page.getByTestId("recently-deleted").locator("summary");
  await big(summary);
  await summary.tap();
  await expect(page.getByTestId("recently-deleted")).not.toHaveAttribute("open", "");
  await summary.tap();
  await big(page.getByRole("button", { name: "Restore Touch Delete" }));
  await page.getByRole("button", { name: "Restore Touch Delete" }).tap();
  await expect(page).toHaveURL(/\/garage\?restored=/, { timeout: 15_000 });
  // No on-screen keyboard was needed: nothing here is typed.
  await expect(page.getByTestId("wall-keyboard")).toBeHidden();
  await context.close();
});

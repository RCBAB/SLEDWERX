import { deflateSync } from "node:zlib";

import { createClient } from "@supabase/supabase-js";
import { expect, test, type Locator, type Page } from "@playwright/test";

import { NEEDS_SUPABASE, PASSWORD, SLED_URL, addSled, hasSupabase, shareSled, signUp, uniqueEmail } from "./helpers";

// Snowmobile photo framing (development plan item 5, Migration 16): Adjust
// photo on the snowmobile page, in Edit details and while adding a
// snowmobile; one saved framing used by every card. Needs the local Supabase stack.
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
const dialog = (page: Page) => page.getByRole("dialog", { name: "Adjust photo" });
const frame = (page: Page) => dialog(page).getByTestId("framing-frame");
/** A 64 x 36 (16:9) PNG with a gradient, made here (large enough to drag around). */
const WIDE_PNG = (() => {
  const [width, height] = [64, 36];
  const rows = Buffer.concat(
    Array.from({ length: height }, (_, y) =>
      Buffer.from([0, ...Array.from({ length: width }, (_, x) => [(x * 4) % 256, (y * 7) % 256, 120]).flat()]),
    ),
  );
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
})();

/** How a photo is drawn: Fill / Fit and the CSS the framing produced. */
async function drawn(img: Locator) {
  return img.evaluate((el: HTMLImageElement) => `${el.style.objectFit}|${el.style.objectPosition}|${el.style.transform || "none"}`);
}

async function stored(email: string, sledId: string) {
  const api = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  await api.auth.signInWithPassword({ email, password: PASSWORD });
  const { data } = await api.from("sleds").select("photo_fit, photo_focus_x, photo_focus_y, photo_zoom").eq("id", sledId).single();
  return data ? `${data.photo_fit}|${Number(data.photo_focus_x)}|${Number(data.photo_focus_y)}|${Number(data.photo_zoom)}` : null;
}

/** Drags the photo in the editor (mouse; the same pointer events as a finger). */
async function drag(page: Page, dx: number, dy: number) {
  const box = (await frame(page).boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let n = 1; n <= 5; n++) await page.mouse.move(x + (dx * n) / 5, y + (dy * n) / 5);
  await page.mouse.up();
}

async function zoomIn(page: Page, taps: number) {
  for (let n = 0; n < taps; n++) await dialog(page).getByRole("button", { name: "Zoom in" }).click();
}

test("Add snowmobile: frame the photo before saving; the snowmobile page and every card show it the same way", async ({ page }) => {
  const email = uniqueEmail("frame-add");
  await signUp(page, email);
  await page.goto("/garage/new");
  await visible(page.getByLabel("Manufacturer")).fill("Polaris");
  await visible(page.getByLabel("Model", { exact: true })).fill("RMK");
  await visible(page.getByLabel("Model year")).fill("2024");
  await visible(page.getByLabel("Nickname (optional)")).fill("Framed");
  await visible(page.getByLabel("Odometer (miles)")).fill("100");
  await page.locator('input[name="photo"]').setInputFiles({ name: "wide.png", mimeType: "image/png", buffer: WIDE_PNG });
  await expect(page.getByRole("img", { name: "Snowmobile photo" })).toBeVisible();

  await page.getByRole("button", { name: "Adjust photo" }).click();
  await expect(dialog(page).getByTestId("framing-previews").locator("figure")).toHaveCount(3);
  await expect(dialog(page).getByTestId("framing-previews")).toContainText("My Snowmobiles");
  await expect(dialog(page).getByTestId("framing-previews")).toContainText("Garage Board");
  await expect(dialog(page).getByTestId("framing-previews")).toContainText("Wall Display");
  await zoomIn(page, 5);
  await expect(dialog(page).getByTestId("framing-zoom")).toHaveText("1.5×");
  await drag(page, -60, 30);
  await dialog(page).getByRole("button", { name: "Use this framing" }).click();
  await expect(dialog(page)).toBeHidden();
  const preview = await drawn(page.getByRole("img", { name: "Snowmobile photo" }));
  expect(preview).toContain("scale(1.5)");

  await page.getByRole("button", { name: "Add snowmobile" }).click();
  await expect(page).toHaveURL(SLED_URL, { timeout: 15_000 });
  const sledId = SLED_URL.exec(page.url())![1];
  await expect(visible(page.getByText("Snowmobile added."))).toBeVisible();
  const saved = (await stored(email, sledId))!;
  expect(saved).toMatch(/^fill\|/);
  expect(saved.endsWith("|1.5")).toBe(true);
  expect(saved).not.toBe("fill|50|50|1.5"); // the drag moved the focal point

  // One framing everywhere: the snowmobile page, My Snowmobiles and the Garage Board.
  const onPage = await drawn(visible(page.getByRole("img", { name: "Framed" })));
  expect(onPage).toBe(preview);
  await page.goto("/garage");
  expect(await drawn(visible(page.getByTestId("sled-card")).getByRole("img", { name: "Framed" }))).toBe(preview);
  await page.goto("/garage/board");
  expect(await drawn(visible(page.getByTestId("garage-sled")).getByRole("img", { name: "Framed" }))).toBe(preview);
  await visible(page.getByRole("button", { name: "Wall display" })).click();
  await expect(visible(page.getByTestId("garage-board"))).toHaveAttribute("data-wall", "on");
  expect(await drawn(visible(page.getByTestId("garage-sled")).getByRole("img", { name: "Framed" }))).toBe(preview);
});

test("snowmobile page: Adjust photo, Fit, Cancel leaves it unchanged, Reset returns to the original framing", async ({ page }) => {
  const email = uniqueEmail("frame-page");
  await signUp(page, email);
  const sledId = await addSled(page, { make: "Ski-Doo", model: "Summit", year: "2023", odometer: "200", nickname: "Summit" }, true);
  const photo = visible(page.getByRole("img", { name: "Summit" }));
  // Existing photos keep their look until adjusted.
  expect(await drawn(photo)).toBe("cover|50% 50%|none");
  expect(await stored(email, sledId)).toBe("fill|50|50|1");

  // Fit: the whole photo, saved and shown at once.
  await page.getByRole("button", { name: "Adjust photo of Summit" }).click();
  await dialog(page).getByRole("button", { name: /^Fit/ }).click();
  // Fit: no zoom controls or zoom value at all; they come back with Fill.
  await expect(dialog(page).getByTestId("framing-zoom-controls")).toHaveCount(0);
  await expect(dialog(page).getByTestId("framing-zoom")).toHaveCount(0);
  await dialog(page).getByRole("button", { name: /^Fill/ }).click();
  await expect(dialog(page).getByRole("button", { name: "Zoom in" })).toBeVisible();
  await dialog(page).getByRole("button", { name: /^Fit/ }).click();
  await expect(dialog(page).getByRole("button", { name: "Zoom in" })).toHaveCount(0);
  await dialog(page).getByRole("button", { name: "Save" }).click();
  await expect(dialog(page)).toBeHidden({ timeout: 15_000 });
  await expect.poll(() => drawn(photo)).toBe("contain|50% 50%|none");
  expect(await stored(email, sledId)).toBe("fit|50|50|1");

  // Cancel: changes in the editor are not saved.
  await page.getByRole("button", { name: "Adjust photo of Summit" }).click();
  await dialog(page).getByRole("button", { name: /^Fill/ }).click();
  await zoomIn(page, 10);
  await dialog(page).getByRole("button", { name: "Cancel" }).click();
  await expect(dialog(page)).toBeHidden();
  expect(await stored(email, sledId)).toBe("fit|50|50|1");
  expect(await drawn(photo)).toBe("contain|50% 50%|none");

  // Reset: back to the original framing.
  await page.getByRole("button", { name: "Adjust photo of Summit" }).click();
  await dialog(page).getByRole("button", { name: "Reset" }).click();
  await dialog(page).getByRole("button", { name: "Save" }).click();
  await expect(dialog(page)).toBeHidden({ timeout: 15_000 });
  await expect.poll(() => drawn(photo)).toBe("cover|50% 50%|none");
  expect(await stored(email, sledId)).toBe("fill|50|50|1");
});

test("Edit details: adjust the current photo; a replaced photo starts with the original framing", async ({ page }) => {
  const email = uniqueEmail("frame-edit");
  await signUp(page, email);
  const sledId = await addSled(page, { make: "Arctic Cat", model: "Riot", year: "2022", odometer: "300", nickname: "Riot" }, true);

  await page.goto(`/garage/${sledId}/edit`);
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Adjust photo" }).click();
  await zoomIn(page, 10);
  await dialog(page).getByRole("button", { name: "Use this framing" }).click();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page).toHaveURL(new RegExp(`/garage/${sledId}\\?saved=1$`), { timeout: 15_000 });
  expect(await stored(email, sledId)).toBe("fill|50|50|2");

  // A different photo: the framing starts again from the original.
  await page.goto(`/garage/${sledId}/edit`);
  // Wait until the form is interactive (its photo field reacts to a chosen file only then).
  await page.waitForLoadState("networkidle");
  await page.locator('input[name="photo"]').setInputFiles({ name: "new.png", mimeType: "image/png", buffer: WIDE_PNG });
  await expect(page.getByRole("button", { name: "Don't use this photo" })).toBeVisible();
  expect(await drawn(page.getByRole("img", { name: "Snowmobile photo" }))).toBe("cover|50% 50%|none");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page).toHaveURL(new RegExp(`/garage/${sledId}\\?saved=1$`), { timeout: 15_000 });
  expect(await stored(email, sledId)).toBe("fill|50|50|1");
});

test("roles: owners and editors adjust; mechanics and viewers can't", async ({ page, browser }) => {
  const ownerEmail = uniqueEmail("frame-own");
  await signUp(page, ownerEmail);
  const sledId = await addSled(page, { make: "Polaris", model: "Khaos", year: "2025", odometer: "50", nickname: "Shared" }, true);
  await expect(page.getByRole("button", { name: "Adjust photo of Shared" })).toBeVisible();

  for (const role of ["editor", "mechanic", "viewer"] as const) {
    const context = await browser.newContext();
    const other = await context.newPage();
    const email = uniqueEmail(`frame-${role}`);
    await signUp(other, email);
    await shareSled(ownerEmail, sledId, email, role);
    await other.goto(`/garage/${sledId}`);
    await expect(visible(other.getByRole("img", { name: "Shared" }))).toBeVisible();
    await expect(other.getByRole("button", { name: "Adjust photo of Shared" })).toHaveCount(role === "editor" ? 1 : 0);
    await context.close();
  }
});

test("Garage Mode touchscreen: large controls, no keyboard or mouse needed", async ({ page }) => {
  await signUp(page, uniqueEmail("frame-touch"));
  const sledId = await addSled(page, { make: "Ski-Doo", model: "Freeride", year: "2024", odometer: "10", nickname: "Touch" }, true);
  await visible(page.getByRole("button", { name: /^Garage Mode/ })).click();
  await page.goto(`/garage/${sledId}`);
  await page.getByRole("button", { name: "Adjust photo of Touch" }).click();
  for (const name of ["Zoom in", "Zoom out", "Cancel", "Save", "Reset"]) {
    const box = (await dialog(page).getByRole("button", { name, exact: true }).boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);
  }
  for (const name of [/^Fill/, /^Fit/])
    expect((await dialog(page).getByRole("button", { name }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await zoomIn(page, 3);
  await expect(dialog(page).getByTestId("framing-zoom")).toHaveText("1.3×");
  // No on-screen keyboard: nothing here is typed.
  await expect(page.getByTestId("wall-keyboard")).toBeHidden();
  await dialog(page).getByRole("button", { name: "Save" }).click();
  await expect(dialog(page)).toBeHidden({ timeout: 15_000 });
  await expect.poll(() => drawn(visible(page.getByRole("img", { name: "Touch" })))).toContain("scale(1.3)");
});

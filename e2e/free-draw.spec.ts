import { expect, test, type Page } from "@playwright/test";

import { NEEDS_SUPABASE, hasSupabase, signUp, uniqueEmail } from "./helpers";

// Free Draw (Garage Mode): drawing tools, undo / redo, clear, save to the
// on-device gallery, reopen, download, delete, keeping the drawing across a
// reload, and Return to Garage.
test.skip(!hasSupabase, NEEDS_SUPABASE);

test.afterEach(async ({ page }, testInfo) => {
  if (testInfo.status === testInfo.expectedStatus) return;
  const text = await page.locator("body").innerText().catch(() => "(no body)");
  console.log(`[${testInfo.title}] url=${page.url()}\n${text.slice(0, 1500)}`);
});

/** RGBA of the drawing layer at a fraction of its width and height. */
function pixel(page: Page, fx: number, fy: number) {
  return page.evaluate(
    ([x, y]) => {
      const canvas = document.querySelector<HTMLCanvasElement>("[data-testid=draw-canvas]")!;
      const data = canvas.getContext("2d")!.getImageData(Math.floor(canvas.width * x), Math.floor(canvas.height * y), 1, 1).data;
      return Array.from(data);
    },
    [fx, fy],
  );
}
const alphaAt = async (page: Page, fx: number, fy: number) => (await pixel(page, fx, fy))[3];

async function point(page: Page, fx: number, fy: number) {
  const box = (await page.getByTestId("draw-surface").boundingBox())!;
  return { x: box.x + box.width * fx, y: box.y + box.height * fy };
}

async function stroke(page: Page, from: [number, number], to: [number, number]) {
  const a = await point(page, ...from);
  const b = await point(page, ...to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(a.x + ((b.x - a.x) * i) / 10, a.y + ((b.y - a.y) * i) / 10);
  await page.mouse.up();
}

async function tap(page: Page, fx: number, fy: number) {
  const p = await point(page, fx, fy);
  await page.mouse.click(p.x, p.y);
}

async function ready(page: Page) {
  await expect(page.getByTestId("free-draw")).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.querySelector<HTMLCanvasElement>("[data-testid=draw-canvas]")?.width ?? 0)).toBeGreaterThan(100);
  await expect.poll(async () => (await page.getByTestId("draw-surface").boundingBox())?.width ?? 0).toBeGreaterThan(100);
}

test("Free Draw: draw, undo, save, reopen, download, delete and return to the garage", async ({ page }) => {
  await signUp(page, uniqueEmail("draw"));

  // From the wall display (Garage Mode), the Free Draw tab.
  await page.goto("/garage/board?display=wall");
  await page.getByTestId("wall-free-draw").click();
  await expect(page).toHaveURL(/\/garage\/draw\?from=%2Fgarage%2Fboard%3Fdisplay%3Dwall$/);
  await ready(page);

  // A marker stroke across the middle, then undo and redo.
  await stroke(page, [0.003, 0.5], [0.997, 0.5]); // edge to edge: splits the board in two
  await expect.poll(() => alphaAt(page, 0.5, 0.5)).toBeGreaterThan(200);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => alphaAt(page, 0.5, 0.5)).toBe(0);
  await page.getByRole("button", { name: "Redo" }).click();
  await expect.poll(() => alphaAt(page, 0.5, 0.5)).toBeGreaterThan(200);

  // One-touch Save, with the date and time in the gallery.
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("draw-message")).toContainText("Saved");
  await expect(page.getByTestId("draw-board")).toHaveAttribute("data-unsaved", "no");
  await page.getByRole("button", { name: "Gallery" }).click();
  const gallery = page.getByTestId("draw-gallery");
  await expect(gallery.getByTestId("gallery-item")).toHaveCount(1);
  await expect(gallery.getByTestId("gallery-date")).toContainText(String(new Date().getFullYear()));
  await gallery.getByRole("button", { name: "Back to drawing" }).click();

  // The drawing is still there after a reload (kept on this device).
  await page.reload();
  await ready(page);
  await expect.poll(() => alphaAt(page, 0.5, 0.5)).toBeGreaterThan(200);
  await expect(page.getByTestId("draw-board")).not.toHaveAttribute("data-drawing-id", "");

  // Background, fill, stamp and a shape.
  await page.getByRole("button", { name: "Black", exact: true }).click();
  await expect(page.getByTestId("draw-board")).toHaveAttribute("data-background", "#000000");
  await expect(page.getByTestId("draw-board")).toHaveAttribute("data-unsaved", "yes");
  await page.getByRole("button", { name: "Color #ef4444" }).click();
  await page.getByRole("button", { name: "Fill", exact: true }).click();
  await tap(page, 0.5, 0.2);
  await expect.poll(() => pixel(page, 0.5, 0.2)).toEqual([239, 68, 68, 255]);
  await expect.poll(() => pixel(page, 0.5, 0.9)).toEqual([0, 0, 0, 0]); // below the line: not filled
  await page.getByRole("button", { name: "Color #22c55e" }).click();
  await page.getByRole("button", { name: "Stamps" }).click();
  await page.getByRole("button", { name: "Star" }).click();
  await tap(page, 0.5, 0.8);
  await expect.poll(() => pixel(page, 0.5, 0.8)).toEqual([34, 197, 94, 255]);
  await page.getByRole("button", { name: "Shapes" }).click();
  await page.getByRole("button", { name: "Square" }).click();
  await stroke(page, [0.1, 0.65], [0.3, 0.95]);
  await expect(page.getByRole("button", { name: "Undo" })).toBeEnabled();

  // Clear asks first.
  await page.getByRole("button", { name: "Clear" }).click();
  const clear = page.getByRole("dialog", { name: "Clear the board?" });
  await clear.getByRole("button", { name: "Clear" }).click();
  await expect(clear).toBeHidden();
  await expect.poll(() => alphaAt(page, 0.5, 0.5)).toBe(0);

  // New drawing offers to save the unsaved one first.
  await page.getByRole("button", { name: "New drawing" }).click();
  const ask = page.getByRole("dialog", { name: "Save this drawing first?" });
  await ask.getByRole("button", { name: "Don't save" }).click();
  await expect(page.getByTestId("draw-board")).toHaveAttribute("data-drawing-id", "");
  await expect(page.getByTestId("draw-board")).toHaveAttribute("data-unsaved", "no");

  // Reopen the saved drawing from the gallery, download it, then delete it.
  await page.getByRole("button", { name: "Gallery" }).click();
  await gallery.getByRole("button", { name: /Open drawing from/ }).click();
  await expect(gallery).toBeHidden();
  await expect.poll(() => alphaAt(page, 0.5, 0.5)).toBeGreaterThan(200);
  await expect(page.getByTestId("draw-board")).toHaveAttribute("data-background", "#ffffff");

  await page.getByRole("button", { name: "Gallery" }).click();
  const [file] = await Promise.all([page.waitForEvent("download"), gallery.getByRole("button", { name: /Download drawing from/ }).click()]);
  expect(file.suggestedFilename()).toMatch(/^free-draw-\d{4}-\d{2}-\d{2}-\d{4}\.png$/);
  await gallery.getByRole("button", { name: /Delete drawing from/ }).click();
  const del = page.getByRole("dialog", { name: "Delete this drawing?" });
  await del.getByRole("button", { name: "Delete" }).click();
  await expect(gallery.getByTestId("gallery-item")).toHaveCount(0);
  await expect(gallery.getByText("No saved drawings yet.")).toBeVisible();
  await gallery.getByRole("button", { name: "Back to drawing" }).click();
  // Still on the board, just not in the gallery any more.
  await expect.poll(() => alphaAt(page, 0.5, 0.5)).toBeGreaterThan(200);

  // Return to Garage: back to the wall display, which works as before.
  await page.getByRole("button", { name: "Return to Garage" }).click();
  await expect(page).toHaveURL(/\/garage\/board\?display=wall$/);
  await expect(page.getByTestId("garage-board")).toHaveAttribute("data-wall", "on");

  // With Garage Mode on, Free Draw is also in the header, and returns to that page.
  await page.getByRole("button", { name: "Exit wall display" }).click();
  await page.goto("/garage/parts");
  await page.getByTestId("free-draw-link").click();
  await ready(page);
  await expect.poll(() => alphaAt(page, 0.5, 0.5)).toBeGreaterThan(200); // the drawing was kept
  await page.getByRole("button", { name: "Return to Garage" }).click();
  await expect(page).toHaveURL(/\/garage\/parts$/);
});

test("Free Draw needs sign-in, and only returns to garage pages", async ({ page }) => {
  await page.goto("/garage/draw?from=https%3A%2F%2Fexample.com");
  await expect(page).toHaveURL(/\/login\?next=/);
  await signUp(page, uniqueEmail("draw2"));
  await page.goto("/garage/draw?from=https%3A%2F%2Fexample.com");
  await expect(page.getByTestId("free-draw")).toBeVisible();
  await page.getByRole("button", { name: "Return to Garage" }).click();
  await expect(page).toHaveURL(/\/garage\/board$/);
});

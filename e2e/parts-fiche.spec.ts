import { expect, test } from "@playwright/test";

import { NEEDS_SUPABASE, addSled, hasSupabase, signUp, uniqueEmail, currentNavEntry } from "./helpers";

// Parts Fiche, Version 1: external manufacturer catalogs (links only), from
// the main navigation and from each sled, with year, model and VIN to copy.
test.skip(!hasSupabase, NEEDS_SUPABASE);


test("Parts Fiche: sled sheet with copy, matching catalog, and the standalone page", async ({ page, context, browserName }) => {
  if (browserName === "chromium") await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await signUp(page, uniqueEmail("fiche"));

  // A Polaris sled: its catalog is chosen from the make.
  await addSled(page, { make: "polaris", model: "Indy 550", year: "2019", odometer: "1200", vin: "SN1PR5ES9KC123456" });
  await page.getByRole("button", { name: /Parts Fiche for/ }).click();
  const sheet = page.getByRole("dialog", { name: "Parts Fiche" });
  await expect(sheet.getByTestId("fiche-year")).toHaveText("2019");
  await expect(sheet.getByTestId("fiche-model")).toHaveText("Indy 550");
  await expect(sheet.getByTestId("fiche-vin")).toHaveText("SN1PR5ES9KC123456");
  const polaris = sheet.getByTestId("fiche-open-polaris");
  await expect(polaris).toHaveAttribute("href", "https://www.polaris.com/en-us/snowmobiles/parts/");
  await expect(polaris).toHaveAttribute("target", "_blank");
  await expect(polaris).toHaveAttribute("rel", /noopener/);
  await expect(sheet.getByTestId("fiche-open-arctic-cat")).toHaveCount(0);

  await sheet.getByRole("button", { name: "Copy VIN / serial" }).click();
  await expect(sheet.getByRole("button", { name: "Copy VIN / serial" })).toContainText(/Copied|Select to copy/);
  if (browserName === "chromium") {
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("SN1PR5ES9KC123456");
  }
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toBeHidden();

  // An Arctic Cat sled without a VIN: no VIN to copy.
  await addSled(page, { make: "Arctic Cat", model: "ZR 600", year: "2024", odometer: "300" });
  await page.getByRole("button", { name: /Parts Fiche for/ }).click();
  await expect(sheet.getByTestId("fiche-vin")).toHaveText("Not recorded");
  await expect(sheet.getByRole("button", { name: "Copy VIN / serial" })).toHaveCount(0);
  await expect(sheet.getByTestId("fiche-open-arctic-cat")).toHaveAttribute("href", "https://www.countrycat.com/arctic-cat-parts");
  await sheet.getByRole("button", { name: "Close" }).click();

  // Another make: no catalog yet, with a pointer to the Parts Fiche page.
  await addSled(page, { make: "Ski-Doo", model: "Summit", year: "2022", odometer: "50" });
  await page.getByRole("button", { name: /Parts Fiche for/ }).click();
  await expect(sheet.getByTestId("fiche-no-catalog")).toContainText("No parts catalog is set up for Ski-Doo yet.");
  await sheet.getByRole("link", { name: "Parts Fiche" }).click();

  // The standalone page: both manufacturers, no snowmobile needed.
  await expect(page).toHaveURL(/\/garage\/fiche$/);
  await expect(page.getByRole("heading", { level: 1, name: "Parts Fiche" })).toBeVisible();
  await expect(page.getByTestId("fiche-catalog-arctic-cat")).toBeVisible();
  await expect(page.getByTestId("fiche-catalog-polaris")).toBeVisible();
  await expect(page.getByTestId("fiche-open-polaris")).toHaveAttribute("target", "_blank");
  // The sidebar marks Parts Fiche; on phones, More (Parts Fiche is under it).
  await expect(currentNavEntry(page)).toHaveText(test.info().project.name === "mobile" ? "More" : "Parts Fiche");

  // Opening a catalog leaves SledWerx open: a new tab is requested. The
  // external site itself is not loaded by the test.
  await context.route(/countrycat\.com/, (route) => route.fulfill({ status: 200, body: "catalog" }));
  const [tab] = await Promise.all([context.waitForEvent("page"), page.getByTestId("fiche-open-arctic-cat").click()]);
  await expect(page).toHaveURL(/\/garage\/fiche$/);
  await tab.close();
});

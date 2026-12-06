import { expect } from "@playwright/test";
import type { Locator } from "@playwright/test";

/**
 * Clicks until what the click opens shows. A page from the server can be
 * clicked before React has made it work, the first time a cold server
 * serves it, and that click does nothing.
 */
export async function clickToOpen(control: Locator, opened: Locator) {
  await expect(async () => {
    if (!(await opened.isVisible())) await control.click();
    await expect(opened).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 10_000 });
}

/**
 * Fills in a field until the control it enables can be used, for the same
 * reason. React never hears of a value filled in before it works, nor of the
 * same value filled in again, so each try clears the field first.
 */
export async function fillToEnable(
  field: Locator,
  value: string,
  control: Locator,
) {
  await expect(async () => {
    await field.fill("");
    await field.fill(value);
    await expect(control).toBeEnabled({ timeout: 1000 });
  }).toPass({ timeout: 10_000 });
}

/** Clicks a radio button or a checkbox until it's chosen, for the same reason. */
export async function choose(radio: Locator) {
  await expect(async () => {
    if (!(await radio.isChecked())) await radio.click();
    await expect(radio).toBeChecked({ timeout: 1000 });
  }).toPass({ timeout: 10_000 });
}

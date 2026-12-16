import { expect, type Page } from "@playwright/test";

export async function addRoster(page: Page) {
  await page.goto("#/roster");
  await page.locator("textarea").fill(["9 Lee F", "17 Smith F", "22 Ito F", "4 Park D", "6 Moss D", "31 Ward G"].join("\n"));
  await page.getByRole("button", { name: "Add players" }).click();
  await expect(page.getByText("#31")).toBeVisible();
}

async function pick(page: Page, unit: string, numbers: number[]) {
  await page.locator("button.unit", { hasText: unit }).first().click();
  for (const n of numbers) await page.locator(".sheet button.num", { has: page.locator(`b:text-is("${n}")`) }).click();
  await page.locator(".sheet").getByRole("button", { name: "Done" }).click();
}

/** Roster, a new game vs Hawks, L1 / D1 / goalie, then Start game with L1 + D1 on the ice. */
export async function startGame(page: Page) {
  await addRoster(page);
  await page.goto("#/new-game");
  await page.locator("input[list=opponents]").fill("Northside Hawks");
  await page.getByRole("button", { name: "Set lines" }).click();
  await pick(page, "L1", [9, 17, 22]);
  await pick(page, "D1", [4, 6]);
  await page.locator("button.unit", { hasText: /^G/ }).click();
  await page.locator(".sheet button.num", { has: page.locator('b:text-is("31")') }).click();
  await page.locator(".sheet").getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: /Start game/ }).click();
  await page.locator(".chip-row .chip", { hasText: /^L1$/ }).click();
  await page.locator(".chip-row .chip", { hasText: /^D1$/ }).click();
}

export async function goalUs(page: Page, scorer: number, assists: number[] = []) {
  await page.locator(".entry").getByRole("button", { name: "Goal us" }).click();
  await page.locator(".sheet button.num", { has: page.locator(`b:text-is("${scorer}")`) }).click();
  for (const a of assists) await page.locator(".sheet button.num", { has: page.locator(`b:text-is("${a}")`) }).click();
  await page.locator(".sheet").getByRole("button", { name: "Save goal" }).click();
}

export const score = (page: Page) => page.locator(".score");

/** Waits until the service worker controls the page, so the app is cached for offline use. */
export async function waitForOffline(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  if (!(await page.evaluate(() => Boolean(navigator.serviceWorker.controller)))) await page.reload();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
}

import { expect, test } from "@playwright/test";
import { publish } from "./global-setup";
import { startGame, waitForOffline } from "./helpers";

test.afterEach(() => publish("a"));

// D17: a new version is offered only when no game is live, and never reloads mid-game.
test("an update waits until the game is over", async ({ page }) => {
  await page.goto("./");
  await waitForOffline(page);
  await startGame(page);

  // Publish version B and make the phone check for it.
  publish("b");
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    await reg?.update();
  });
  await expect.poll(() => page.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration())?.waiting))).toBe(true);

  const banner = page.getByRole("button", { name: /Update ready/ });
  // Give the update check time to finish, so "hidden" means held back, not "not noticed yet".
  await page.waitForTimeout(2000);
  await expect(banner).toBeHidden();

  // Play to Final.
  for (const step of ["End P1", "Start P2", "End P2", "Start P3", "End P3", "Final"]) {
    await page.locator(".scorebar .chip").nth(0).click();
    await page.locator(".sheet").getByRole("button", { name: step, exact: true }).click();
  }
  await page.goto("#/");

  await expect(banner).toBeVisible();
  // Tapping it activates version B and reloads the app.
  await Promise.all([page.waitForEvent("load"), banner.click()]);
  await page.goto("#/backup");
  await expect(page.getByText("App version e2e-b")).toBeVisible();
});

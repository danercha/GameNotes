import { expect, test } from "@playwright/test";
import { goalUs, score, startGame, waitForOffline } from "./helpers";

// "Works at the rink with no signal" (D10, D16): the published build, served from the
// GitHub Pages sub-path, opens and logs with the network off.
test("with the network off, the app reopens and still logs a game", async ({ page, context }) => {
  await page.goto("./");
  await waitForOffline(page);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Bench" })).toBeVisible();

  await startGame(page);
  await goalUs(page, 22);
  await expect(score(page)).toContainText("US 1");

  // Still there after another offline reopen.
  await page.reload();
  await expect(score(page)).toContainText("US 1");
});

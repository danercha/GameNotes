import { expect, test } from "@playwright/test";
import { goalUs, score, startGame } from "./helpers";

// Wiring check: screen → store → engine → screen (D10).
test("log a goal, undo it from the card, then restore it from the event list", async ({ page }) => {
  await startGame(page);

  await goalUs(page, 17, [9, 4]);
  const card = page.locator(".undo");
  await expect(card).toContainText("Goal us #17 (#9, #4)");
  await expect(score(page)).toContainText("US 1");

  // ✕ on the undo card removes the goal (D8).
  await card.getByRole("button", { name: /Undo/ }).click();
  await expect(score(page)).toContainText("US 0");

  // The removed goal stays in the list, greyed, and can be restored in place (D11).
  const row = page.locator(".events li", { hasText: "Goal us #17" });
  await expect(row).toHaveClass(/deleted/);
  await row.getByRole("button", { name: "Restore" }).click();
  await expect(score(page)).toContainText("US 1");
  await expect(row).not.toHaveClass(/deleted/);
});

test("their penalty offers the power play, and taking it sets strength", async ({ page }) => {
  await page.goto("./");
  await startGame(page);
  await page.locator(".entry").getByRole("button", { name: "Penalty them" }).click();
  await page.locator(".sheet input").fill("8");
  await page.locator(".sheet").getByRole("button", { name: "Save penalty" }).click();

  const suggestion = page.locator(".suggestion");
  await expect(suggestion).toContainText("Go PP?");
  // No PP unit was set up in this game, so only dismiss is offered.
  await suggestion.getByRole("button", { name: "✕" }).click();
  await expect(suggestion).toBeHidden();

  await page.locator(".scorebar .strength").click();
  await page.locator(".sheet").getByRole("button", { name: "PP" }).click();
  await expect(page.locator(".scorebar .strength")).toHaveText("PP");
});

test("a test game can be deleted after confirming", async ({ page }) => {
  await startGame(page);
  await goalUs(page, 17);

  await page.getByRole("button", { name: "Delete this game" }).click();
  await page.locator(".sheet").getByRole("button", { name: "Keep it" }).click();
  await expect(score(page)).toContainText("US 1");

  await page.getByRole("button", { name: "Delete this game" }).click();
  await page.locator(".sheet").getByRole("button", { name: "Delete game" }).click();
  await expect(page.getByRole("heading", { name: "Bench" })).toBeVisible();
  await expect(page.getByText("vs Northside Hawks")).toHaveCount(0);
  await expect(page.getByText("No games yet")).toBeVisible();
});

import { expect, test, type Page } from "@playwright/test";
import { score, startGame } from "./helpers";

async function say(page: Page, words: string) {
  await page.locator("#say").fill(words);
  await page.getByRole("button", { name: "Log", exact: true }).click();
}

// D10 scenario 1: type a phrase → Log → undo card → ✕ → score reverts.
test("a spoken goal logs from the box, and ✕ on its card undoes it", async ({ page }) => {
  await startGame(page);
  await say(page, "We scored 17 assist 9 and 4");

  const card = page.locator(".undo");
  await expect(card).toContainText("Goal us #17 (#9, #4)");
  await expect(score(page)).toContainText("US 1");
  await expect(page.locator("#say")).toHaveValue("");

  await card.getByRole("button", { name: /Undo/ }).click();
  await expect(score(page)).toContainText("US 0");
});

test("tapping chips and Log keeps the keyboard up (focus stays in the box)", async ({ page }) => {
  await startGame(page);
  const box = page.locator("#say");
  await box.focus();
  await page.locator(".chip-row .chip", { hasText: /^L1$/ }).click();
  await expect(box).toBeFocused();
  await say(page, "L1 D1");
  await expect(page.locator(".undo")).toContainText("On: L1 D1");
  await expect(box).toBeFocused();
});

test("words about the other team that logged an event can be turned into a scouting note", async ({ page }) => {
  await startGame(page);
  await say(page, "Their 22 scored");
  await expect(score(page)).toContainText("1 THEM");

  await page.locator(".undo").getByRole("button", { name: "It's a note" }).click();
  await expect(score(page)).toContainText("0 THEM");
  await expect(page.locator(".events li", { hasText: "Scout: Their 22 scored" })).toBeVisible();
});

test("an unclear penalty waits in Needs review until answered", async ({ page }) => {
  await startGame(page);
  await say(page, "Penalty on 9 tripping");

  const tray = page.locator(".review", { hasText: "Needs review" });
  await expect(tray).toContainText("Whose penalty?");
  await tray.getByRole("button", { name: "Penalty them #9 tripping 2'" }).click();
  await expect(tray).toBeHidden();
  await expect(page.locator(".events li", { hasText: "Penalty them #9 tripping 2'" })).toBeVisible();
});

test("a number not on the roster is logged as #23? and can be added afterwards", async ({ page }) => {
  await startGame(page);
  await say(page, "We scored 23");
  await expect(score(page)).toContainText("US 1");

  const fix = page.locator(".review", { hasText: "#23?" });
  await fix.getByRole("button", { name: "Fix #23" }).click();
  await page.locator(".sheet input").fill("Call Up");
  await page.locator(".sheet").getByRole("button", { name: "Add #23" }).click();
  await expect(fix).toBeHidden();
  await expect(page.locator(".events li", { hasText: "Goal us #23" }).first()).not.toContainText("#23?");
});

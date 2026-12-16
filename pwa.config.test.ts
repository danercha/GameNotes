import { describe, expect, test } from "bun:test";
import { BASE, manifest, pwaOptions } from "./pwa.config";

// GitHub Pages serves from a sub-path: if base, scope and start_url drift apart,
// the installed app breaks offline or opens outside its scope (D23).
describe("PWA config", () => {
  test("base is a /name/ sub-path", () => {
    expect(BASE).toMatch(/^\/[^/]+\/$/);
  });

  test("manifest scope and start_url match the base path", () => {
    expect(manifest.scope).toBe(BASE);
    expect(manifest.start_url).toBe(BASE);
  });

  test("installs as a standalone Home Screen app", () => {
    expect(manifest.display).toBe("standalone");
  });

  // Auto-update could reload the app mid-game (D17).
  test("updates wait for the coach to confirm", () => {
    expect(pwaOptions.registerType).toBe("prompt");
  });
});

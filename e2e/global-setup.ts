// Builds two e2e versions of the app (A and B differ only by build ID, so B is a real
// update with a new service worker) and publishes A to the test server's site folder.
import { execSync } from "node:child_process";
import { cpSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));

export const E2E = join(HERE, "..", ".e2e");

export function publish(version: "a" | "b") {
  const site = join(E2E, "site");
  rmSync(site, { recursive: true, force: true });
  cpSync(join(E2E, version), site, { recursive: true });
}

export default function globalSetup() {
  rmSync(E2E, { recursive: true, force: true });
  for (const v of ["a", "b"] as const) {
    execSync(`bunx vite build --mode e2e --outDir ${join(E2E, v)} --emptyOutDir`, {
      cwd: join(HERE, ".."),
      env: { ...process.env, VITE_BUILD_ID: `e2e-${v}` },
      stdio: "pipe",
    });
  }
  publish("a");
}

// Fails the shipped build if the e2e "pretend installed" switch leaked into it (D16).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const MARKER = "bench-e2e-standalone-override";
const dir = process.argv[2] ?? "dist";

function* files(d: string): Generator<string> {
  for (const name of readdirSync(d)) {
    const p = join(d, name);
    if (statSync(p).isDirectory()) yield* files(p);
    else if (/\.(js|html)$/.test(name)) yield p;
  }
}

const leaks = [...files(dir)].filter((f) => readFileSync(f, "utf8").includes(MARKER));
if (leaks.length) {
  console.error(`e2e override found in the production build: ${leaks.join(", ")}`);
  process.exit(1);
}
console.log("check-no-e2e-override: ok");

// Serves .e2e/site under /GameNotes/, like GitHub Pages (D23). Tests swap the files in
// .e2e/site to simulate publishing a new version.
import { existsSync, statSync } from "node:fs";
import { join, normalize } from "node:path";

const ROOT = join(import.meta.dir, "..", ".e2e", "site");
const BASE = "/GameNotes/";
const PORT = Number(process.env.E2E_PORT ?? 4180);

Bun.serve({
  port: PORT,
  fetch(req) {
    const { pathname } = new URL(req.url);
    if (pathname === "/health") return new Response("ok");
    if (!pathname.startsWith(BASE)) return new Response("not found", { status: 404 });
    let rel = normalize(decodeURIComponent(pathname.slice(BASE.length)));
    if (rel === "." || rel === "") rel = "index.html";
    const file = join(ROOT, rel);
    if (!file.startsWith(ROOT) || !existsSync(file) || statSync(file).isDirectory()) {
      return new Response("not found", { status: 404 });
    }
    // Like GitHub Pages: the service worker must always be re-checked, never served stale.
    const headers = rel === "sw.js" ? { "cache-control": "no-cache" } : undefined;
    return new Response(Bun.file(file), { headers });
  },
});

console.log(`e2e server on http://localhost:${PORT}${BASE}`);

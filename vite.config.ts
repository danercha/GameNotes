import { defineConfig } from "vite";
import preact from "@preact/preset-vite";
import { VitePWA } from "vite-plugin-pwa";
import { BASE, pwaOptions } from "./pwa.config.ts";

export default defineConfig({
  base: BASE,
  plugins: [preact(), VitePWA(pwaOptions)],
});

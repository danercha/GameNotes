import type { VitePWAOptions } from "vite-plugin-pwa";

// GitHub Pages serves a project site from /<repo-name>/ (D23).
// This must match the GitHub repository name exactly, or install and offline loading break.
export const BASE = "/GameNotes/";

export const manifest = {
  name: "Bench",
  short_name: "Bench",
  description: "Voice-first hockey game tracker",
  start_url: BASE,
  scope: BASE,
  display: "standalone",
  orientation: "portrait",
  background_color: "#0b1f3a",
  theme_color: "#0b1f3a",
  icons: [
    { src: "icons/icon-192.png", sizes: "192x192", type: "image/png" },
    { src: "icons/icon-512.png", sizes: "512x512", type: "image/png" },
    { src: "icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
  ],
} satisfies Partial<VitePWAOptions["manifest"]>;

export const pwaOptions: Partial<VitePWAOptions> = {
  // Updates wait for the coach to tap "Update" and are never applied mid-game (D17).
  registerType: "prompt",
  // The app registers the service worker itself through useRegisterSW.
  injectRegister: false,
  manifest,
  includeAssets: ["icons/apple-touch-icon.png"],
  workbox: {
    // Precache the whole app shell so it opens with no signal at the rink.
    globPatterns: ["**/*.{js,css,html,png,svg,webmanifest}"],
  },
};

import { defineConfig, devices } from "@playwright/test";

const PORT = 4180;

// Runs on WebKit, Safari's engine, at iPhone size (D10, D16).
export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: `http://localhost:${PORT}/GameNotes/`,
    trace: "retain-on-failure",
  },
  projects: [{ name: "webkit", use: { ...devices["iPhone 15"] } }],
  webServer: {
    command: "bun e2e/serve.ts",
    url: `http://localhost:${PORT}/health`,
    env: { E2E_PORT: String(PORT) },
    reuseExistingServer: !process.env.CI,
  },
});

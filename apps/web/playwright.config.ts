import { defineConfig, devices } from "@playwright/test";

/**
 * Browser end-to-end tests. They run against a live HIVE (default http://localhost:3000)
 * backed by a real Supabase stack: start both first (`pnpm db:start`, `pnpm dev`).
 */
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 90_000,
  fullyParallel: false,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: process.env.HIVE_URL ?? "http://localhost:3000",
    trace: "off",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }],
});

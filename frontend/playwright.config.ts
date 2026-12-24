import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests run against a live backend (Django ASGI + PostgreSQL + Redis)
 * and the Vite dev server. Start them first (see README) and seed demo data
 * with `python manage.py seed_demo`. Override E2E_BASE_URL / E2E_API_URL if needed.
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 90_000,
  expect: { timeout: 12_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:5173",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});

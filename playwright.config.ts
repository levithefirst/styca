import { defineConfig, devices } from "@playwright/test";

// Runs against the built app and the real local fnn nodes, in the "test"
// namespace with its own ledger, so it never touches the live proof numbers.
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 90_000,
  workers: 1,
  reporter: "list",
  use: { baseURL: "http://127.0.0.1:8091" },
  projects: [
    { name: "phone-390", use: { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: false } },
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1366, height: 900 } } },
  ],
  webServer: {
    command:
      "node --disable-warning=ExperimentalWarning dist/server/main.js",
    url: "http://127.0.0.1:8091/healthz",
    reuseExistingServer: false,
    timeout: 30_000,
    env: {
      PORT: "8091",
      STYCA_NAMESPACE: "test",
      STYCA_DATA_DIR: ".data/e2e",
      STYCA_START_COOLDOWN_MS: "0",
      STYCA_MAX_RUNNING_SHIFTS: "4",
      STYCA_JUDGES_HOUR_MS: "4000",
      STYCA_JUDGES_TICK_MS: "1000",
      STYCA_JUDGES_HOURS: "3",
    },
  },
});

// The editor's browser tests. From this folder:
//
//   npm install && npx playwright install chromium firefox webkit
//   npx playwright test                 # all three browsers
//   npx playwright test --project=chromium
//
// They start `mix umlx serve` on an empty folder (tmp/e2e) and make their own diagrams
// through the API, so they can run in parallel.
const {defineConfig, devices} = require("@playwright/test")
const path = require("path")

const root = path.resolve(__dirname, "../..")
const port = Number(process.env.UMLX_E2E_PORT || 4987)

module.exports = defineConfig({
  testDir: ".",
  testMatch: "*.spec.js",
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: `http://localhost:${port}`,
    viewport: {width: 1440, height: 900},
    trace: "retain-on-failure",
  },
  projects: [
    {name: "chromium", use: {...devices["Desktop Chrome"], viewport: {width: 1440, height: 900}}},
    {name: "firefox", use: {...devices["Desktop Firefox"], viewport: {width: 1440, height: 900}}},
    {name: "webkit", use: {...devices["Desktop Safari"], viewport: {width: 1440, height: 900}}},
  ],
  webServer: {
    command: `rm -rf tmp/e2e && mkdir -p tmp/e2e && mix umlx serve tmp/e2e --no-open --port ${port}`,
    cwd: root,
    url: `http://localhost:${port}/api/tree`,
    timeout: 180_000,
    reuseExistingServer: !process.env.CI,
    stdout: "ignore",
    stderr: "pipe",
  },
})

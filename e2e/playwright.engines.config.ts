import { defineConfig, devices } from '@playwright/test'

/**
 * What only a browser can say about signing in beside the page (KAN-13770), in all three. Needs the built Control:
 *
 *   npm run build && npx playwright install firefox webkit && npm run test:e2e:engines
 */
const PORT = Number(process.env.E2E_ENGINES_PORT || 8098)
const use = { viewport: { width: 1280, height: 800 } }

export default defineConfig({
  testDir: './engines',
  outputDir: '../test-results-engines',
  globalTimeout: 10 * 60_000,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : 3,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    ignoreHTTPSErrors: true,
    proxy: { server: `http://127.0.0.1:${PORT}` },
    trace: 'on-first-retry'
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], ...use } },
    { name: 'webkit', use: { ...devices['Desktop Safari'], ...use } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'], ...use } }
  ],
  webServer: {
    command: `node e2e/engines/sites.mjs ${PORT}`,
    url: `http://127.0.0.1:${PORT}/`,
    cwd: '..',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000
  }
})

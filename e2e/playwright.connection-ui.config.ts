import { defineConfig, devices } from '@playwright/test'
import { VITE_PORT } from './ports'
import { closed } from './closed'

/**
 * Only the connection components' harness (e2e/connection-ui): no printer and no app warm-up, so it
 * starts quickly. Run: E2E_PORT=8991 npx playwright test -c e2e/playwright.connection-ui.config.ts
 */
export default defineConfig({
  testDir: './connection-ui',
  outputDir: '../test-results/connection-ui-run',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: 2,
  reporter: 'list',
  use: {
    proxy: closed(),
    testIdAttribute: 'data-tid',
    baseURL: `http://localhost:${VITE_PORT}`,
    colorScheme: 'dark'
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'phone', use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } } }
  ],
  webServer: {
    command: `npx vite --port ${VITE_PORT} --strictPort`,
    port: VITE_PORT,
    cwd: '..',
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
    env: { E2E: '1', E2E_PORT: String(VITE_PORT) }
  }
})

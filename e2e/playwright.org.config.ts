import { defineConfig, devices } from '@playwright/test'
import { MOCK_PORT } from './ports'

/**
 * The organisation switcher in Control's account menu (KAN-9602) is behind VITE_CONTROL_ORG, which works only on
 * exactly https://control.muon3d.com plus the one extra origin named here. These specs run against a vite started
 * with the flag ON and this port as that origin, with the console served on the same origin by the tests:
 *
 *   E2E_ORG_PORT=8691 E2E_MOCK_PORT=7691 npm run test:e2e:org
 */
const ORG_PORT = Number(process.env.E2E_ORG_PORT || 8691)
const ORG_ORIGIN = `http://localhost:${ORG_PORT}`

export default defineConfig({
  testDir: './org',
  globalTimeout: 20 * 60_000,
  outputDir: '../test-results/org',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : 3,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: ORG_ORIGIN,
    testIdAttribute: 'data-tid',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    colorScheme: 'dark',
    locale: 'en-GB',
    timezoneId: 'Europe/London'
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } } },
    { name: 'phone', use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } } }
  ],
  webServer: [
    {
      command: `${process.env.PYTHON || 'python'} e2e/mock/moonraker.py ${MOCK_PORT}`,
      port: MOCK_PORT,
      cwd: '..',
      reuseExistingServer: !process.env.CI,
      timeout: 60_000
    },
    {
      command: `npx vite --port ${ORG_PORT} --strictPort`,
      port: ORG_PORT,
      cwd: '..',
      reuseExistingServer: false,
      timeout: 240_000,
      stdout: 'pipe',
      env: { E2E: '1', E2E_PORT: String(ORG_PORT), VITE_CONTROL_ORG: 'true', VITE_CONTROL_ACCOUNTS_E2E_ORIGIN: ORG_ORIGIN }
    }
  ]
})

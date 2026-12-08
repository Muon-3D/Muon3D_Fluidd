import { defineConfig, devices } from '@playwright/test'
import { REPORTS_MOCK_PORT, REPORTS_PORT } from './ports'

// The shared e2e/fixtures.ts and e2e/global-setup.ts read MOCK_PORT from ports.ts when each worker starts; workers
// inherit this variable, so they talk to this config's mock printer.
process.env.E2E_MOCK_PORT = String(REPORTS_MOCK_PORT)

/**
 * Send a report and automatic crash reports (KAN-7224, E07 SPEC 5.1 to 5.4) are behind VITE_CONTROL_REPORTS, which is
 * OFF in every shipped build and works only on exactly https://control.muon3d.com, so the main run never draws them.
 * These specs run against a vite started with the flag ON and this port named as the one extra origin it may work on;
 * the console is faked per test (e2e/fakes/console.ts):
 *
 *   npm run test:e2e:reports
 */
export default defineConfig({
  globalTimeout: 20 * 60_000,
  outputDir: '../test-results-reports',
  timeout: 240_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : 3,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: `http://localhost:${REPORTS_PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    colorScheme: 'dark'
  },
  projects: [
    {
      name: 'desktop',
      testDir: './reports',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 }, testIdAttribute: 'data-tid' }
    },
    {
      name: 'phone',
      testDir: './reports',
      use: { ...devices['Pixel 7'], viewport: { width: 360, height: 780 }, testIdAttribute: 'data-tid' }
    }
  ],
  webServer: [
    {
      command: `${process.env.PYTHON || 'python'} e2e/mock/moonraker.py ${REPORTS_MOCK_PORT}`,
      port: REPORTS_MOCK_PORT,
      cwd: '..',
      reuseExistingServer: !process.env.CI,
      timeout: 60_000
    },
    {
      command: `npx vite --port ${REPORTS_PORT} --strictPort`,
      port: REPORTS_PORT,
      cwd: '..',
      reuseExistingServer: !process.env.CI,
      timeout: 240_000,
      stdout: 'pipe',
      env: {
        E2E: '1',
        E2E_PORT: String(REPORTS_PORT),
        VITE_CONTROL_REPORTS: 'true',
        VITE_CONTROL_E2E_ORIGIN: `http://localhost:${REPORTS_PORT}`,
        VITE_CONTROL_ACCOUNTS_E2E_ORIGIN: `http://localhost:${REPORTS_PORT}`,
        VITE_CONTROL_ACCOUNTS_SIGNIN: 'true',
        VITE_CONTROL_ACCOUNTS_URL: `http://localhost:${REPORTS_PORT}/accounts`
      }
    }
  ]
})

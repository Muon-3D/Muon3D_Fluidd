import { defineConfig, devices } from '@playwright/test'
import { E2E_HELP_MOCK_PORT, E2E_HELP_PORT } from './ports'
import { closed } from './closed'

const HELP_ORIGIN = `http://localhost:${E2E_HELP_PORT}`

export default defineConfig({
  testDir: './help',
  globalTimeout: 20 * 60_000,
  outputDir: '../test-results/help',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : 3,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    proxy: closed(),
    baseURL: HELP_ORIGIN,
    testIdAttribute: 'data-tid',
    trace: 'on-first-retry',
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
      command: `${process.env.PYTHON || 'python'} e2e/mock/moonraker.py ${E2E_HELP_MOCK_PORT}`,
      port: E2E_HELP_MOCK_PORT,
      cwd: '..',
      reuseExistingServer: !process.env.CI,
      timeout: 60_000
    },
    {
      command: `npx vite --port ${E2E_HELP_PORT} --strictPort`,
      port: E2E_HELP_PORT,
      cwd: '..',
      reuseExistingServer: false,
      timeout: 240_000,
      stdout: 'pipe',
      env: {
        E2E: '1',
        E2E_PORT: String(E2E_HELP_PORT),
        VITE_CONTROL_HELP: 'true',
        VITE_CONTROL_E2E_ORIGIN: HELP_ORIGIN,
        VITE_CONTROL_ACCOUNTS_SIGNIN: 'false',
        VITE_CONTROL_ACCOUNTS_E2E_ORIGIN: HELP_ORIGIN
      }
    }
  ]
})

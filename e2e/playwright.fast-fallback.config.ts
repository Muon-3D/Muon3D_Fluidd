import { defineConfig, devices } from '@playwright/test'
import base from './playwright.config'

/**
 * KAN-9748 in both engines: Chromium (has Local Network Access) and WebKit (has not). The main suite runs the same spec
 * in Chromium only. Run: npx playwright test -c e2e/playwright.fast-fallback.config.ts
 */
export default defineConfig({
  ...base,
  testMatch: 'control/fast-fallback-9748.spec.ts',
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'webkit', use: { ...devices['Desktop Safari'], viewport: { width: 1440, height: 900 } } }
  ]
})

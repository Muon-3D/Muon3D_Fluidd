import { defineConfig } from '@playwright/test'
import base from './playwright.config'

export default defineConfig({
  ...base,
  testMatch: '**/control/frame-response.spec.ts',
  workers: 1,
  projects: (['chromium', 'firefox', 'webkit'] as const).map(browserName => ({
    name: browserName,
    use: { browserName, viewport: { width: 1440, height: 900 } }
  }))
})

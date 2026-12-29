import { defineConfig, devices } from '@playwright/test'
import base from './playwright.config'

export default defineConfig({
  ...base,
  workers: 2,
  testMatch: '**/control/side-*.spec.ts',
  projects: [
    ...base.projects!,
    { name: 'webkit', use: { ...devices['Desktop Safari'], viewport: { width: 1280, height: 800 } } }
  ]
})

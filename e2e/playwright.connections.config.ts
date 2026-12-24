import { readFileSync } from 'node:fs'
import { defineConfig, devices } from '@playwright/test'
import base from './playwright.config'

/**
 * The connections suite (CONNECTIONS.md): the files listed in connections/suite.json, in the browsers listed there.
 * Run all of it, with the unit tests and the guard: npm run test:connections
 */
const suite = JSON.parse(readFileSync(new URL('./connections/suite.json', import.meta.url), 'utf8')) as {
  browser: Array<{ file: string, browsers: string[] }>,
  unsteady: Array<{ file: string, title: string, ticket: string }>
}

// Tests known to be red now and then are named in suite.json, not dropped: they run apart and decide nothing
// (CONNECTIONS_UNSTEADY=1), until their ticket makes them steady.
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const unsteady = suite.unsteady.map(test => new RegExp(`${escape(test.file.split('/').pop()!)}.*${escape(test.title)}`))
const DEVICES = { chromium: devices['Desktop Chrome'], webkit: devices['Desktop Safari'], firefox: devices['Desktop Firefox'] }

export default defineConfig({
  ...base,
  testIgnore: [],
  ...(process.env.CONNECTIONS_UNSTEADY ? { grep: unsteady } : { grepInvert: unsteady }),
  outputDir: '../test-results/connections',
  // A CI job has ten minutes in all.
  globalTimeout: process.env.CI ? 9 * 60_000 : 0,
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 3 : 3,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  projects: Object.entries(DEVICES).map(([name, device]) => ({
    name,
    testMatch: suite.browser.filter(entry => entry.browsers.includes(name)).map(entry => `**/${entry.file}`),
    use: { ...device, viewport: { width: 1440, height: 900 } }
  }))
})

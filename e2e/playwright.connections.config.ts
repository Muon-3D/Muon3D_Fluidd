import { readFileSync } from 'node:fs'
import { defineConfig, devices } from '@playwright/test'
import base from './playwright.config'

/**
 * The connections suite (CONNECTIONS.md): the files listed in connections/suite.json, in the browsers listed there.
 * Run all of it, with the unit tests and the guard: npm run test:connections
 */
const suite = JSON.parse(readFileSync(new URL('./connections/suite.json', import.meta.url), 'utf8')) as {
  browser: Array<{ file: string, browsers: string[] }>,
  unsteady: Array<{ file: string, title: string, ticket: string }>,
  notIn: Array<{ file: string, title: string, browsers: string[], why: string }>
}

// Tests known to be red now and then are named in suite.json, not dropped: they run apart and decide nothing
// (CONNECTIONS_UNSTEADY=1), until their ticket makes them steady.
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// A title written with `${how}` stands for each of the tests it makes.
const asRun = (title: string) => title.split(/\$\{[^}]*\}/).map(escape).join('.*')
const named = (test: { file: string, title: string }) => new RegExp(`${escape(test.file.split('/').pop()!)}.*${asRun(test.title)}`)
const unsteady = suite.unsteady.map(named)
// Single tests a browser does not run, each with its reason in suite.json ("notIn").
const notIn = (browser: string) => suite.notIn.filter(test => test.browsers.includes(browser)).map(named)
const DEVICES = { chromium: devices['Desktop Chrome'], webkit: devices['Desktop Safari'], firefox: devices['Desktop Firefox'] }

export default defineConfig({
  ...base,
  testIgnore: [],
  ...(process.env.CONNECTIONS_UNSTEADY ? { grep: unsteady } : {}),
  outputDir: '../test-results/connections',
  // A CI job has ten minutes in all.
  globalTimeout: process.env.CI ? 9 * 60_000 : 0,
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  // Two in CI, as the whole E2E run has: with three on the same machine, menus were still being redrawn under a press.
  workers: process.env.CI ? 2 : 3,
  reporter: [
    ...(process.env.CI ? [['github'] as const] : []),
    ['list'] as const,
    // What really ran, for the guard (--ran).
    ...(process.env.CONNECTIONS_REPORT ? [['../tools/connections-reporter.mjs'] as const] : [])
  ],
  projects: Object.entries(DEVICES).map(([name, device]) => ({
    name,
    grepInvert: [...notIn(name), ...(process.env.CONNECTIONS_UNSTEADY ? [] : unsteady)],
    testMatch: suite.browser.filter(entry => entry.browsers.includes(name)).map(entry => `**/${entry.file}`),
    use: { ...device, viewport: { width: 1440, height: 900 } }
  }))
})

/**
 * KAN-7224 smoke: with VITE_CONTROL_REPORTS on (playwright.reports.config.ts) Control still loads as before, the
 * reports services start, and nothing is sent or drawn until something fails.
 */
import { test, expect } from '../fixtures'
import { reportsFake, serveConsoleHere } from '../fakes/console'
import { REPORTS_PORT } from '../ports'

const ORIGIN = `http://localhost:${REPORTS_PORT}`

test('Control loads with reports on and sends nothing by itself', async ({ page, open, account }) => {
  account.reports = reportsFake()
  await serveConsoleHere(page, account, ORIGIN)
  await page.addInitScript(() => sessionStorage.setItem('muon.cloud.silent', '1'))
  const errors: string[] = []
  page.on('pageerror', err => errors.push(err.message))

  await open('/')
  expect(await page.evaluate(() => typeof window.__m3dReports?.crash)).toBe('function')
  await expect(page.getByTestId('crash-prompt')).toHaveCount(0)
  await page.waitForTimeout(500)
  expect(account.reports!.posts).toHaveLength(0)
  expect(errors).toEqual([])
})

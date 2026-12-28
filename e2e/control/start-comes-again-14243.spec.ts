/**
 * KAN-14243: one of the app's files is dropped on its way to the browser. The start comes again by itself, once; dropped
 * again, the page says at once how to stop a printer, and offers to load again. Until the app is there, no stop is on
 * the page, so none can be lost by this.
 *
 * On a build as on the page server: `playwright.prod.config.ts` serves one.
 */
import { test, expect, ready, PRINTER } from '../fixtures'
import type { Page } from '@playwright/test'

/** The app itself, which the small first script asks for (src/start.ts). */
const APP = /\/src\/main\.ts|\/assets\/main-[^/]*\.js/
const LATE = "Control isn't loading. To stop a printer, use its own screen or unplug it."
const EARLY = 'Control is still loading. To stop a printer now, use its own screen or unplug it.'

/** The browser drops the app's file in the first `times` pages, however often each asks for it. */
async function dropped (page: Page, times: number) {
  const seen = { pages: 0, dropped: 0 }
  page.on('request', request => { if (request.isNavigationRequest() && request.frame() === page.mainFrame()) seen.pages++ })
  await page.route(APP, route => {
    if (seen.pages > times) return route.continue()
    seen.dropped++
    return route.abort('aborted')
  })
  return seen
}

test('a file of the app dropped once: the page comes again by itself, and the app with its stop is there', async ({ page }) => {
  const seen = await dropped(page, 1)
  await page.goto(`${PRINTER}/`)
  await ready(page)
  expect(seen.dropped).toBeGreaterThan(0)
  expect(seen.pages).toBe(2)
  await expect(page.getByText(LATE)).toBeHidden()
  await expect(page.getByTestId('header-stop')).toBeVisible()
  // The address is as it was.
  expect(new URL(page.url()).search).toBe('')
})

test('dropped again: it does not go on by itself, says how to stop, and Load again brings the app', async ({ page }) => {
  const seen = await dropped(page, 2)
  await page.goto(`${PRINTER}/`)
  await expect(page.getByText(LATE)).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText(EARLY)).toBeHidden()
  expect(seen.pages).toBe(2)
  await page.waitForTimeout(4000)
  expect(seen.pages).toBe(2)
  await page.getByRole('link', { name: 'Load again' }).click()
  await ready(page)
  expect(seen.pages).toBe(3)
  await expect(page.getByTestId('header-stop')).toBeVisible()
})

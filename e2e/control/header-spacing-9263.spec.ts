/**
 * KAN-9263 (Jack, 8 Dec): the header's right-hand items are one gap apart, especially either side of the
 * light/dark toggle. Desktop only: the phone bar squeezes its gaps on purpose to fit five icons.
 *
 * The toggle is measured against whatever sits either side of it. The bell shows when signed in, or when a printer
 * has notices, and the toggle is pulled 6 px toward it. Without the bell the toggle is the first item in the actions
 * (on desktop the search box is outside them), Sign-in is its only neighbour, and nothing pulls it.
 * - signed in: the bell is on the left (asserted);
 * - signed out with no printer in config.json (`endpoints: []`): no bell (asserted), the one deterministic case;
 * - signed out with a printer known: the bell comes and goes with the printer's notices, so whichever shows is measured.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { usePrinter, PRESETS } from './printer'

/** No printer known to Control: no mock printer in config.json, so no bell when signed out. */
async function withNoPrinters (page: Page) {
  await page.route('**/config.json', async route => {
    const response = await route.fetch()
    const config = await response.json()
    config.blacklist = [...(config.blacklist ?? []), 'localhost', '127.0.0.1']
    config.endpoints = []
    await route.fulfill({ response, json: config })
  })
}

const cases = [
  { name: 'printer-served, signed out', printerHosted: true, signedIn: false, noPrinters: false, bell: null },
  { name: 'printer-served, signed in', printerHosted: true, signedIn: true, noPrinters: false, bell: true },
  { name: 'hosted with a printer, signed out', printerHosted: false, signedIn: false, noPrinters: false, bell: null },
  { name: 'hosted with a printer, signed in', printerHosted: false, signedIn: true, noPrinters: false, bell: true },
  { name: 'hosted, signed out, no printer', printerHosted: false, signedIn: false, noPrinters: true, bell: false }
]

for (const c of cases) {
  test.describe(c.name, () => {
    test.use({ printerHosted: c.printerHosted, signedIn: c.signedIn, serviceWorkers: 'block' })

    test('the bar has no theme switch (it is in the account menu), and its icons fit', async ({ page, isMobile }) => {
      test.skip(isMobile, 'the phone bar squeezes its gaps to fit')
      if (c.noPrinters) await withNoPrinters(page)
      else if (c.printerHosted) await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
      await page.goto('/')
      await ready(page)
      // The theme lives in the account menu (KAN-9888): nothing for it in the bar.
      await expect(page.getByTestId('theme-toggle')).toHaveCount(0)
      // The case really is what its name says: the bell is there or it is not. With a printer known and nobody
      // signed in, the bell comes and goes with the printer's notices, so that case measures whichever it got.
      if (c.bell !== null) await expect(page.getByTestId('notices-bell')).toHaveCount(c.bell ? 1 : 0)
      const bar = await page.evaluate(() => {
        const actions = document.querySelector('.app-header__actions') as HTMLElement
        const signIn = actions.querySelector('.muon-account__sign-in')
        return {
          signInMargin: signIn ? getComputedStyle(signIn).marginLeft : null,
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
        }
      })
      const why = JSON.stringify(bar)
      expect(bar.overflow, why).toBeLessThanOrEqual(0)
      if (!c.signedIn) expect(bar.signInMargin, why).toBe('4px')
    })
  })
}

test.describe('the longer search text at 1200 px', () => {
  test.use({ signedIn: true, serviceWorkers: 'block' })

  test('is not cut off', async ({ page, isMobile }, info) => {
    test.skip(isMobile, 'desktop width')
    await page.setViewportSize({ width: 1200, height: 800 })
    await page.goto('/')
    await ready(page)
    const text = page.locator('.app-header__cmd-text')
    await expect(text).toHaveText('Search printers, files and actions')
    const cut = await text.evaluate(el => el.scrollWidth - el.clientWidth)
    expect(cut).toBeLessThanOrEqual(0)
    if (process.env.E2E_SUITE_SCREENSHOTS) {
      await page.screenshot({ path: info.outputPath('search-1200.png'), clip: { x: 0, y: 0, width: 1200, height: 80 }, animations: 'disabled' })
    }
  })
})

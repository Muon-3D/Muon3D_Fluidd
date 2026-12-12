/**
 * KAN-9263 (Jack, 8 Dec), updated for KAN-9888: the header's right-hand items are one gap apart, and there
 * is no theme toggle in the bar any more (Theme lives in the account menu). Desktop only: the phone bar
 * squeezes its gaps on purpose to fit five icons.
 *
 * The bell shows when signed in, or when a printer has notices.
 * - signed in: the bell is on the left (asserted), the avatar follows one 8 px gap after it;
 * - signed out with no printer in config.json (`endpoints: []`): no bell (asserted), the one deterministic case;
 * - signed out with a printer known: the bell comes and goes with the printer's notices, so whichever shows is measured.
 * The Sign-in pill gets the avatar initials' 4 px (its edge is its ink, theirs sits inside the square),
 * so bell→Sign-in is 12 px of box gap where bell→avatar is 8 px: the same visible space.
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

    test('no theme toggle in the bar, and the right-hand items keep their one gap', async ({ page, isMobile }) => {
      test.skip(isMobile, 'the phone bar squeezes its gaps to fit')
      if (c.noPrinters) await withNoPrinters(page)
      else if (c.printerHosted) await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
      await page.goto('/')
      await ready(page)
      // KAN-9888: the header toggle is gone in every one of these cases.
      await expect(page.getByTestId('theme-toggle')).toHaveCount(0)
      await expect(page.locator('.app-header').getByTestId('theme-toggle')).toHaveCount(0)
      // The case really is what its name says: the bell is there or it is not. With a printer known and nobody
      // signed in, the bell comes and goes with the printer's notices, so that case measures whichever it got.
      if (c.bell !== null) await expect(page.getByTestId('notices-bell')).toHaveCount(c.bell ? 1 : 0)
      // Boxes, left to right: the bell, then the avatar or the Sign-in pill (its ⋯ follows inside the account menu).
      const sides = await page.evaluate(() => {
        const actions = document.querySelector('.app-header__actions') as HTMLElement
        const items = [...actions.querySelectorAll('.muon-notices__bell, .muon-account__avatar, .muon-account__sign-in')]
          .filter(el => (el as HTMLElement).offsetParent !== null)
        const boxes = items.map(el => {
          const r = el.getBoundingClientRect()
          return { kind: el.matches('.muon-notices__bell') ? 'bell' : el.matches('.muon-account__avatar') ? 'avatar' : 'sign-in', left: r.left, right: r.right }
        })
        const signIn = actions.querySelector('.muon-account__sign-in')
        return {
          boxes,
          gaps: boxes.slice(1).map((box, i) => box.left - boxes[i].right),
          signInMargin: signIn ? getComputedStyle(signIn).marginLeft : null,
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
        }
      })
      const why = JSON.stringify(sides)
      expect(sides.overflow, why).toBeLessThanOrEqual(0)
      expect(sides.boxes.length, why).toBeGreaterThanOrEqual(1)
      // One gap between consecutive items: 8 px, plus the Sign-in pill's 4 px (see the header note).
      sides.gaps.forEach((gap, i) => {
        const expected = sides.boxes[i + 1].kind === 'sign-in' ? 12 : 8
        expect(Math.abs(gap - expected), why).toBeLessThanOrEqual(1)
      })
      if (!c.signedIn) expect(sides.signInMargin, why).toBe('4px')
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

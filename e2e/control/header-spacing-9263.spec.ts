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

    test('the theme toggle has the same visible space either side', async ({ page, isMobile }) => {
      test.skip(isMobile, 'the phone bar squeezes its gaps to fit')
      if (c.noPrinters) await withNoPrinters(page)
      else if (c.printerHosted) await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
      await page.goto('/')
      await ready(page)
      await expect(page.getByTestId('theme-toggle')).toBeVisible()
      // The case really is what its name says: the bell is there or it is not. With a printer known and nobody
      // signed in, the bell comes and goes with the printer's notices, so that case measures whichever it got.
      if (c.bell !== null) await expect(page.getByTestId('notices-bell')).toHaveCount(c.bell ? 1 : 0)
      // What the eye sees: the bell's glyph, the toggle's track, the avatar's initials or the sign-in pill.
      const sides = await page.evaluate(() => {
        const ink = (el: Element) => {
          const inner = el.matches('.muon-notices__bell')
            ? el.querySelector('svg')
            : el.matches('.muon-account__avatar')
              ? el.querySelector('.muon-account__initials')
              : el.matches('.theme-toggle') ? el.querySelector('.theme-toggle__track') : el
          return (inner ?? el).getBoundingClientRect()
        }
        const actions = document.querySelector('.app-header__actions') as HTMLElement
        const items = [...actions.querySelectorAll('.app-header__icon[data-tid="command-bar-open"], .muon-notices__bell, .theme-toggle, .muon-account__avatar, .muon-account__sign-in')]
          .filter(el => (el as HTMLElement).offsetParent !== null)
        const at = items.findIndex(el => el.matches('.theme-toggle'))
        const toggle = ink(items[at])
        const signIn = actions.querySelector('.muon-account__sign-in')
        return {
          first: at === 0,
          left: items[at - 1]?.className ?? null,
          before: at > 0 ? toggle.left - ink(items[at - 1]).right : null,
          after: at < items.length - 1 ? ink(items[at + 1]).left - toggle.right : null,
          signInMargin: signIn ? getComputedStyle(signIn).marginLeft : null,
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
        }
      })
      const why = JSON.stringify(sides)
      expect(sides.overflow, why).toBeLessThanOrEqual(0)
      expect(sides.after, why).not.toBeNull()
      expect(sides.after!, why).toBeGreaterThanOrEqual(6)
      if (c.bell ?? (sides.left ?? '').includes('muon-notices__bell')) {
        expect(sides.first, why).toBe(false)
        expect(Math.abs(sides.before! - sides.after!), why).toBeLessThanOrEqual(1)
      } else {
        // Nothing to the toggle's left inside the actions (the box is outside them), and no pull on the toggle.
        // Nothing to the toggle's left inside the actions (the search box is outside them), and no pull on it.
        expect(sides.first, why).toBe(true)
        expect(sides.before, why).toBeNull()
        await expect(page.getByTestId('theme-toggle')).toHaveCSS('margin-left', '0px')
        await expect(page.getByTestId('theme-toggle')).toHaveCSS('margin-left', '0px')
      }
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

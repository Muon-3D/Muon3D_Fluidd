/**
 * KAN-9263 (Jack, 8 Dec): the header's right-hand items are one gap apart, especially either side of the
 * light/dark toggle. Desktop only: the phone bar squeezes its gaps on purpose to fit five icons.
 *
 * The toggle is measured against whatever sits either side of it. The bell shows when signed in, or when a printer
 * has notices, and the toggle is pulled 6 px toward it. Without the bell the toggle is the first item in the actions
 * (on desktop the search box is outside them), Sign-in is its only neighbour, and nothing pulls it.
 * - signed in: the bell is on the left (asserted);
 * - signed out with a printer known: the bell comes and goes with the printer's notices, so whichever shows is measured.
 * Control's own pages (hosted) have no toggle and no bell: header-chrome-9484a.spec.ts.
 */
import { test, expect, ready } from '../fixtures'
import { usePrinter, PRESETS } from './printer'

// Only a printer's own origin has the light/dark toggle in the bar now: Control's own pages moved it into the menu
// (KAN-9484), so these cases are served by the printer.
const cases = [
  { name: 'printer-served, signed out', printerHosted: true, signedIn: false, bell: null },
  { name: 'printer-served, signed in', printerHosted: true, signedIn: true, bell: true }
]

for (const c of cases) {
  test.describe(c.name, () => {
    test.use({ printerHosted: c.printerHosted, signedIn: c.signedIn, serviceWorkers: 'block' })

    test('the theme toggle has the same visible space either side', async ({ page, isMobile }) => {
      test.skip(isMobile, 'the phone bar squeezes its gaps to fit')
      if (c.printerHosted) await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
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
      // One 12 px gap: 8 px between items plus the 4 px inset of the avatar or Sign-in (at 1280 px).
      expect(sides.after!, why).toBeCloseTo(12, 0)
      if (c.bell ?? (sides.left ?? '').includes('muon-notices__bell')) {
        expect(sides.first, why).toBe(false)
        expect(Math.abs(sides.before! - sides.after!), why).toBeLessThanOrEqual(1)
      } else {
        // Nothing to the toggle's left inside the actions (the search box is outside them), and no pull on it.
        expect(sides.first, why).toBe(true)
        expect(sides.before, why).toBeNull()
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

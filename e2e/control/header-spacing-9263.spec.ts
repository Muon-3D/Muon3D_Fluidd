/**
 * KAN-9263 (Jack, 8 Dec): the header's right-hand items are one gap apart, especially either side of the
 * light/dark toggle. Desktop only: the phone bar squeezes its gaps on purpose to fit five icons.
 *
 * The toggle is measured against whatever sits either side of it: on the hosted home page signed out there is no
 * bell, so the search button is its left neighbour; on a printer or signed in, the bell is.
 */
import { test, expect, ready } from '../fixtures'
import { usePrinter, PRESETS } from './printer'

for (const where of ['printer-served', 'hosted'] as const) {
  for (const signedIn of [false, true]) {
    test.describe(`${where}, ${signedIn ? 'signed in' : 'signed out'}`, () => {
      test.use({ printerHosted: where === 'printer-served', signedIn, serviceWorkers: 'block' })

      test('the theme toggle has the same visible space either side', async ({ page, isMobile }) => {
        test.skip(isMobile, 'the phone bar squeezes its gaps to fit')
        if (where === 'printer-served') await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
        await page.goto('/')
        await ready(page)
        await expect(page.getByTestId('theme-toggle')).toBeVisible()
        // What the eye sees: the bell's glyph, the toggle's track, the avatar's initials, the search glyph or the
        // sign-in pill.
        const sides = await page.evaluate(() => {
          const ink = (el: Element) => {
            const inner = el.matches('.muon-notices__bell, .app-header__icon')
              ? el.querySelector('svg')
              : el.matches('.muon-account__avatar')
                ? el.querySelector('.muon-account__initials')
                : el.matches('.theme-toggle') ? el.querySelector('.theme-toggle__track') : el
            return (inner ?? el).getBoundingClientRect()
          }
          const actions = document.querySelector('.app-header__actions') as HTMLElement
          const items = [...actions.querySelectorAll('.app-header__icon[data-tid="command-bar-open"], .muon-notices__bell, .theme-toggle, .muon-account__avatar, .muon-account__sign-in')]
          const at = items.findIndex(el => el.matches('.theme-toggle'))
          const toggle = ink(items[at])
          return {
            left: items[at - 1]?.className ?? null,
            before: at > 0 ? toggle.left - ink(items[at - 1]).right : null,
            after: at < items.length - 1 ? ink(items[at + 1]).left - toggle.right : null
          }
        })
        expect(sides.after).not.toBeNull()
        expect(sides.before, JSON.stringify(sides)).not.toBeNull()
        expect(Math.abs(sides.before! - sides.after!), JSON.stringify(sides)).toBeLessThanOrEqual(1)
        expect(sides.after!, JSON.stringify(sides)).toBeGreaterThanOrEqual(6)
      })
    })
  }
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

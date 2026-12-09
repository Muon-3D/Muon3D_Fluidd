/**
 * KAN-9263 (Jack, 8 Dec): the header's right-hand items are one gap apart, especially either side of the
 * light/dark toggle. Desktop only: the phone bar squeezes its gaps on purpose to fit five icons.
 */
import { test, expect, ready } from '../fixtures'
import { usePrinter, PRESETS } from './printer'

test.use({ printerHosted: true, serviceWorkers: 'block' })

for (const signedIn of [false, true]) {
  test.describe(signedIn ? 'signed in' : 'signed out', () => {
    test.use({ signedIn })

    test('the theme toggle has the same visible space either side', async ({ page, isMobile }) => {
      test.skip(isMobile, 'the phone bar squeezes its gaps to fit')
      await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
      await page.goto('/')
      await ready(page)
      await expect(page.getByTestId('theme-toggle')).toBeVisible()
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
        const items = [...actions.querySelectorAll('.muon-notices__bell, .theme-toggle, .muon-account__avatar, .muon-account__sign-in')]
        const at = items.findIndex(el => el.matches('.theme-toggle'))
        const toggle = ink(items[at])
        return {
          before: at > 0 ? toggle.left - ink(items[at - 1]).right : null,
          after: at < items.length - 1 ? ink(items[at + 1]).left - toggle.right : null
        }
      })
      expect(sides.after).not.toBeNull()
      if (sides.before !== null) expect(Math.abs(sides.before - sides.after!), JSON.stringify(sides)).toBeLessThanOrEqual(1)
      const gaps = [sides.after!]
      expect(gaps[0]).toBeGreaterThanOrEqual(6)
    })
  })
}

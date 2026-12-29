import { appearance } from './notice-helpers'
import type { Locator, Page } from '@playwright/test'
import { expect, test } from '../fixtures'
import { NEARBY, threeNearby } from './three-nearby'

test.use({ serviceWorkers: 'block' })
test.skip(({ isMobile }) => !isMobile, 'phone touch input')

// Tap the same screen point twice. Resolving the button a second time would
// wait for an overlapping stop to move away or scroll it out of the way.
async function doubleTap (page: Page, opener: Locator, row: Locator, sent: () => number) {
  let posts = 0
  page.on('request', request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/printer/emergency_stop') posts++
  })
  const { x, y, hit } = await opener.evaluate(el => {
    const r = el.getBoundingClientRect()
    const x = Math.round(r.left + r.width / 2)
    const y = Math.round(r.top + r.height / 2)
    return { x, y, hit: el.contains(document.elementFromPoint(x, y)) }
  })
  expect(hit).toBe(true)
  await page.touchscreen.tap(x, y)
  await page.waitForTimeout(120)
  const open = await row.isVisible()
  await page.touchscreen.tap(x, y)
  await page.waitForTimeout(700)
  expect(sent()).toBe(0)
  expect(posts).toBe(0)
  expect(open, 'the first tap opened the stop menu').toBe(true)
  await expect(page.locator('.muon-shell[data-notice-room]')).toHaveCount(0)
  await expect(page.getByTestId('stop-notice')).toHaveCount(0)
  // A deliberate tap must still reach the mock printer.
  await expect(row).toBeVisible()
  await row.tap()
  await expect.poll(sent).toBeGreaterThan(0)
  await expect(row).toBeHidden()
  await expect(page.locator('.muon-shell[data-notice-room] .stop-notice')).toBeVisible()
}

for (const [width, height] of [[568, 160], [320, 223], [390, 844]]) {
  test.describe(`${width}x${height}`, () => {
    test.use({ viewport: { width, height } })

    test.describe('printers', () => {
      test.use({ signedIn: true })
      for (const view of ['cards', 'list']) {
        test(`two quick taps on ${view} dots send no stop`, async ({ page }) => {
          const { printer, sent } = await threeNearby(page, view)
          const dots = page.locator(`.printer-more[aria-label$=" ${NEARBY[1].name}"]:visible`).first()
          // Leave the dots between the fixed bars, level with the first row on short screens.
          await dots.evaluate(el => {
            const bottom = document.querySelector('.app-tab-bar__tabs')?.getBoundingClientRect().top ?? innerHeight
            const r = el.getBoundingClientRect()
            window.scrollBy({ top: r.top + r.height / 2 - Math.min(bottom - 18, innerHeight / 2 + 18), behavior: 'instant' })
          })
          const row = page.getByTestId(view === 'cards' ? 'card-menu-estop' : 'menu-estop')
          await doubleTap(page, dots, row, () => sent.length + printer.called('printer.emergency_stop').length)
          expect([...new Set(sent)]).toEqual([NEARBY[1].at])
        })
      }
    })

    for (const signedIn of [true, false]) {
      test.describe(signedIn ? 'bar menu' : 'account button', () => {
        test.use({ signedIn })
        test('two quick taps send no stop', async ({ page }) => {
          const printer = await appearance(page)
          const opener = page.locator('.app-header [data-stop-menu]:visible')
          const row = page.locator(signedIn ? '.stop-menu__stop:visible' : '.acct-menu__stop:visible')
          await expect(opener).toBeVisible()
          await doubleTap(page, opener, row, () => printer.called('printer.emergency_stop').length)
        })
      })
    }
  })
}

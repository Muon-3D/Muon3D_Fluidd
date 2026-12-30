/**
 * A second press of a menu's Emergency stop, in a hurry, is a second stop of the same printer (KAN-14806): the menu stays
 * where it is until a moment after the last press, so nothing that lies under it is pressed. By touch, mouse and Enter, in
 * a card's menu, a list row's, the top bar's and the signed-out account menu.
 */
import type { Locator, Page } from '@playwright/test'
import { expect, test } from '../fixtures'
import { appearance } from './notice-helpers'
import { NEARBY, threeNearby } from './three-nearby'

test.use({ serviceWorkers: 'block' })

/** Every click the page hears from now on: whether it was on a menu's stop. */
async function watchClicks (page: Page) {
  await page.evaluate(() => {
    const heard: boolean[] = []
    ;(window as never as { heard: boolean[] }).heard = heard
    window.addEventListener('click', event => heard.push(!!(event.target as Element).closest('[data-stop-row]')), true)
  })
  return () => page.evaluate(() => (window as never as { heard: boolean[] }).heard)
}

type Way = 'touch' | 'mouse' | 'Enter'

async function pressTwice (page: Page, way: Way, row: Locator, sent: () => number) {
  await expect(row).toBeVisible()
  const box = (await row.boundingBox())!
  const x = box.x + box.width / 2
  const y = box.y + Math.min(box.height / 2, 22)
  const press = () => way === 'touch' ? page.touchscreen.tap(x, y) : way === 'mouse' ? page.mouse.click(x, y) : page.keyboard.press('Enter')
  if (way === 'Enter') await row.focus()
  const clicks = await watchClicks(page)

  await press()
  await expect.poll(sent).toBeGreaterThan(0)
  await page.waitForTimeout(120)
  const first = sent()
  expect(await row.boundingBox()).toEqual(box)
  await press()
  await expect.poll(sent).toBeGreaterThan(first)
  expect(await row.boundingBox()).toEqual(box)
  if (way === 'Enter') await expect(row).toBeFocused()
  // Nothing was pressed but the stop.
  expect((await clicks()).every(Boolean)).toBe(true)

  await page.waitForTimeout(700)
  await expect(row).toBeHidden()
  // A third press is the page's own: it reaches whatever is there by now.
  const before = (await clicks()).length
  if (way === 'Enter') return
  await press()
  await expect.poll(async () => (await clicks()).length).toBeGreaterThan(before)
}

for (const [width, height] of [[568, 160], [320, 223], [390, 844]]) {
  test.describe(`${width}x${height}`, () => {
    test.use({ viewport: { width, height } })

    for (const way of ['touch', 'mouse', 'Enter'] as const) {
      test.describe(way, () => {
        test.beforeEach(({ isMobile }) => {
          test.skip(way === 'touch' && !isMobile, 'phone touch input')
          test.skip(way === 'mouse' && isMobile, 'a mouse')
        })

        test.describe('printers', () => {
          test.use({ signedIn: true })
          for (const view of ['cards', 'list']) {
            test(`${view}: a second press is a second stop of the same printer`, async ({ page }) => {
              const { printer, sent } = await threeNearby(page, view)
              await page.locator(`.printer-more[aria-label$=" ${NEARBY[1].name}"]:visible`).first().click()
              const row = page.getByTestId(view === 'cards' ? 'card-menu-estop' : 'menu-estop')
              await pressTwice(page, way, row, () => sent.length + printer.called('printer.emergency_stop').length)
              expect([...new Set(sent)]).toEqual([NEARBY[1].at])
            })
          }
        })

        for (const signedIn of [true, false]) {
          test.describe(signedIn ? 'bar menu' : 'account button', () => {
            test.use({ signedIn })
            test('a second press is a second stop', async ({ page }) => {
              const printer = await appearance(page)
              await page.locator('.app-header [data-stop-menu]:visible').click()
              const row = page.locator(signedIn ? '.stop-menu__stop:visible' : '.acct-menu__stop:visible')
              await pressTwice(page, way, row, () => printer.called('printer.emergency_stop').length)
            })
          })
        }
      })
    }
  })
}

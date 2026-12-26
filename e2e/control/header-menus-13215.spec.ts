/**
 * KAN-13215, KAN-13614: the two menus of the top bar that hold the emergency stop on a page that is not a printer's own:
 * the signed-out account menu, and the three dots for everybody else. A double press on their button leaves them open and
 * sends nothing; opened by a key, the keyboard starts below the stop.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { PRESETS, usePrinter } from './printer'

test.use({ serviceWorkers: 'block', hasTouch: true })

const button = (page: Page) => page.locator('.app-header [data-stop-menu]:visible')
const stop = (page: Page) => page.locator('.menuable__content__active [data-tid="estop"]:visible')

for (const signedIn of [false, true]) {
  test.describe(signedIn ? 'signed in' : 'signed out', () => {
    test.use({ signedIn })

    async function settings (page: Page) {
      const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
      printer.state.answers['printer.emergency_stop'] = 'ok'
      await page.goto('/settings/appearance')
      await ready(page)
      await expect(button(page)).toBeVisible()
      return () => printer.called('printer.emergency_stop').length
    }

    for (const how of ['double click', 'double tap'] as const) {
      test(`a ${how} on the button leaves the menu open and sends nothing; one press on the stop sends`, async ({ page }) => {
        const sent = await settings(page)
        const box = (await button(page).boundingBox())!
        const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
        if (how === 'double click') await page.mouse.dblclick(x, y, { delay: 60 })
        else {
          await page.touchscreen.tap(x, y)
          await page.waitForTimeout(120)
          await page.touchscreen.tap(x, y)
        }
        await page.waitForTimeout(700)
        await expect(stop(page)).toBeVisible()
        expect(sent()).toBe(0)
        await stop(page).click()
        await expect.poll(sent).toBe(1)
      })
    }

    test('a second press after half a second closes it, as ever', async ({ page }) => {
      await settings(page)
      await button(page).click()
      await expect(stop(page)).toBeVisible()
      await page.waitForTimeout(700)
      await button(page).click()
      await expect(stop(page)).toHaveCount(0)
    })
  })
}

test('opened by a key, the account menu starts below the stop: a second Enter sends nothing, and Shift+Tab reaches it', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the keyboard is a computer\'s')
  const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  printer.state.answers['printer.emergency_stop'] = 'ok'
  await page.goto('/settings/appearance')
  await ready(page)
  await button(page).focus()
  await page.keyboard.press('Enter')
  await expect(stop(page)).toBeVisible()
  const where = () => page.evaluate(() => {
    const at = document.activeElement as HTMLElement
    return at.closest('[data-tid="signed-out-menu"]') ? at.dataset.tid ?? at.textContent!.trim() : 'outside'
  })
  await expect.poll(where).not.toBe('outside')
  expect(await where()).not.toBe('estop')
  await page.keyboard.press('Shift+Tab')
  expect(await where()).toBe('estop')
  expect(printer.called('printer.emergency_stop').length).toBe(0)
  await page.keyboard.press('Enter')
  await expect.poll(() => printer.called('printer.emergency_stop').length).toBe(1)
})

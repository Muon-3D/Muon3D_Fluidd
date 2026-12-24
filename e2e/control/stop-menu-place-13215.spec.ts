/**
 * KAN-13215: a card's menu never opens with Emergency stop under the point that opened it, at the top or the bottom of
 * the window. A double click therefore sends nothing; one press on the entry, or Enter, sends it at once.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { PRESETS, usePrinter } from './printer'

test.use({ serviceWorkers: 'block' })

const dots = (page: Page) => page.getByRole('button', { name: /^(More actions for|Options for) / }).first()
const entry = (page: Page) => page.locator('.menuable__content__active:visible').getByRole('menuitem', { name: /^Emergency stop/ })
const notice = (page: Page) => page.getByTestId('stop-notice')

for (const view of ['cards', 'list']) {
  for (const edge of ['top', 'bottom'] as const) {
    for (const scheme of ['light', 'dark'] as const) {
      test(`${view}, ${edge} edge, ${scheme}: a double click sends nothing, one press sends`, async ({ page }) => {
        await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
        await page.emulateMedia({ colorScheme: scheme })
        for (const delay of [40, 90, 250]) {
          await page.setViewportSize({ width: page.viewportSize()!.width, height: 900 })
          await page.goto(`/?view=${view}`)
          await ready(page)
          const button = dots(page)
          await button.scrollIntoViewIfNeeded()
          const box = (await button.boundingBox())!
          if (edge === 'bottom') await page.setViewportSize({ width: page.viewportSize()!.width, height: Math.ceil(box.y + box.height + 6) })
          await page.waitForTimeout(300)
          const at = (await button.boundingBox())!
          await page.mouse.dblclick(at.x + at.width / 2, at.y + at.height / 2, { delay })
          await page.waitForTimeout(600)
          await expect(notice(page), `${delay} ms`).toHaveCount(0)
        }
        if (!await entry(page).isVisible()) await dots(page).click()
        await entry(page).click()
        await expect(notice(page)).toBeVisible()
      })
    }
  }

  test(`${view}: Enter on the entry sends it`, async ({ page }) => {
    await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    await page.goto(`/?view=${view}`)
    await ready(page)
    await dots(page).focus()
    await page.keyboard.press('Enter')
    await entry(page).focus()
    await page.keyboard.press('Enter')
    await expect(notice(page)).toBeVisible()
  })
}

for (const view of ['cards', 'list']) {
  test(`${view}: the entry stands still from the first frame it is seen`, async ({ page }) => {
    await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    await page.goto(`/?view=${view}`)
    await ready(page)
    await dots(page).scrollIntoViewIfNeeded()
    await page.waitForTimeout(500)
    // Where the stop is at every frame it is drawn, for the half second after the menu opens.
    await page.evaluate(() => {
      const seen: string[] = (window as any).__places = []
      const look = () => {
        const stop = Array.from(document.querySelectorAll('.menuable__content__active [data-action="estop"]'))
          .map(el => el.getBoundingClientRect()).find(r => r.width > 0)
        if (stop) seen.push([stop.x, stop.y, stop.width, stop.height].map(Math.round).join())
        requestAnimationFrame(look)
      }
      look()
    })
    await dots(page).click()
    await expect(entry(page)).toBeVisible()
    await page.waitForTimeout(500)
    const places: string[] = await page.evaluate(() => (window as any).__places)
    expect(places.length).toBeGreaterThan(5)
    expect([...new Set(places)]).toHaveLength(1)
  })
}

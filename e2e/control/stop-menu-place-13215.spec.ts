/**
 * KAN-13215: a card's menu never opens with Emergency stop under the point that opened it, at the top or the bottom of
 * the window. A double click therefore sends nothing; one press on the entry, or Enter, sends it at once.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { PRESETS, usePrinter } from './printer'
import { cardsStill, intoView } from './cards-still'

test.use({ serviceWorkers: 'block' })

const dots = (page: Page) => page.getByRole('button', { name: /^(More actions for|Options for) / }).first()
const entry = (page: Page) => page.locator('.menuable__content__active:visible').getByRole('menuitem', { name: /^Emergency stop/ })

/**
 * Every stop notice the page has shown, kept. "Stopped" closes itself after 6 s; a check that only looks at the page can
 * sleep through it on a busy machine (KAN-14583), and call a stop that went lost, or miss one that should not have gone.
 */
async function keepNotices (page: Page) {
  await page.addInitScript(() => {
    const kept: string[] = (window as any).__stopNotices = []
    new MutationObserver(() => {
      const words = document.querySelector('[data-tid="stop-notice"]')?.textContent?.trim()
      if (words && kept[kept.length - 1] !== words) kept.push(words)
    }).observe(document, { childList: true, subtree: true, characterData: true })
  })
}
const notices = (page: Page) => page.evaluate(() => (window as any).__stopNotices as string[])

/** One press: the printer got exactly one stop, and the page said so. */
async function onceSent (page: Page, printer: Awaited<ReturnType<typeof usePrinter>>) {
  await expect.poll(() => printer.called('printer.emergency_stop').length, { message: 'stops at the printer' }).toBe(1)
  await expect.poll(async () => (await notices(page)).length, { message: 'notices on the page' }).toBeGreaterThan(0)
}

/**
 * The printers have arrived and stand still: the page's own printer is shown, and nothing is still being looked for.
 * A card can be drawn anew while a printer is still being found (KAN-13615); the dots are taken only after that.
 */
async function listed (page: Page) {
  await expect(dots(page)).toBeVisible()
  await expect(page.getByText(/Looking for it on this network/)).toHaveCount(0)
  await cardsStill(page)
}

for (const view of ['cards', 'list']) {
  for (const edge of ['top', 'bottom'] as const) {
    for (const scheme of ['light', 'dark'] as const) {
      test(`${view}, ${edge} edge, ${scheme}: a double click sends nothing, one press sends`, async ({ page }) => {
        const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
        await keepNotices(page)
        await page.emulateMedia({ colorScheme: scheme })
        for (const delay of [40, 90, 250]) {
          await page.setViewportSize({ width: page.viewportSize()!.width, height: 900 })
          await page.goto(`/?view=${view}`)
          await ready(page)
          await listed(page)
          const button = dots(page)
          await intoView(button)
          const box = (await button.boundingBox())!
          if (edge === 'bottom') await page.setViewportSize({ width: page.viewportSize()!.width, height: Math.ceil(box.y + box.height + 6) })
          await page.waitForTimeout(300)
          const at = (await button.boundingBox())!
          await page.mouse.dblclick(at.x + at.width / 2, at.y + at.height / 2, { delay })
          await page.waitForTimeout(600)
          expect(await notices(page), `${delay} ms`).toEqual([])
          expect(printer.called('printer.emergency_stop'), `${delay} ms`).toEqual([])
        }
        if (!await entry(page).isVisible()) await dots(page).click()
        await entry(page).click()
        await onceSent(page, printer)
      })
    }
  }

  test(`${view}: Enter on the entry sends it`, async ({ page }) => {
    const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    await keepNotices(page)
    await page.goto(`/?view=${view}`)
    await ready(page)
    await listed(page)
    await dots(page).focus()
    await page.keyboard.press('Enter')
    await entry(page).focus()
    await page.keyboard.press('Enter')
    await onceSent(page, printer)
  })
}

for (const view of ['cards', 'list']) {
  test(`${view}: the entry stands still from the first frame it is seen`, async ({ page }) => {
    await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    await page.goto(`/?view=${view}`)
    await ready(page)
    await listed(page)
    await intoView(dots(page))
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

for (const width of [320, 390, 1440]) {
  for (const view of ['cards', 'list']) {
    test.describe(`${view} at ${width} px, by a finger`, () => {
      test.use({ hasTouch: true })

      test('a double click, a double tap and a held press on the dots send nothing and leave the menu open', async ({ page }) => {
        const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
        await keepNotices(page)
        const stopsSent = () => printer.called('printer.emergency_stop').length
        await page.setViewportSize({ width, height: 800 })
        for (const how of ['double click', 'double tap', 'held press'] as const) {
          await page.goto(`/?view=${view}`)
          await ready(page)
          await listed(page)
          await intoView(dots(page))
          await page.waitForTimeout(500)
          const box = (await dots(page).boundingBox())!
          const x = box.x + box.width / 2
          const y = box.y + box.height / 2
          const listAt = page.url()
          if (how === 'double click') await page.mouse.dblclick(x, y, { delay: 60 })
          if (how === 'double tap') {
            await page.touchscreen.tap(x, y)
            await page.waitForTimeout(120)
            await page.touchscreen.tap(x, y)
          }
          if (how === 'held press') {
            await page.mouse.move(x, y)
            await page.mouse.down()
            await page.waitForTimeout(1200)
            await page.mouse.up()
          }
          await page.waitForTimeout(700)
          expect(await notices(page), how).toEqual([])
          expect(stopsSent(), `${how}: no stop sent`).toBe(0)
          if (how === 'double tap') {
            // A tap there a moment later is one on the dots again: the menu closes, and still no page opens.
            await expect(entry(page), how).toBeVisible()
            await page.touchscreen.tap(x, y)
            await expect(entry(page), 'a later tap').toHaveCount(0)
            await page.waitForTimeout(300)
            expect(page.url(), 'a later tap').toBe(listAt)
            continue
          }
          // The second press lands where the dots were, whatever lies there by then: no page opens, and the menu stays.
          expect(page.url(), `${how}: still on the list`).toBe(listAt)
          await expect(entry(page), how).toBeVisible()
          // No row lies under the point that was pressed.
          expect(await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('[data-action]'), [x, y]), how).toBe(false)
        }
      })
    })
  }
}

/** "Stop print" comes into the open menu, as when the printer starts to print. */
const startsPrinting = (page: Page) => page.evaluate(() => {
  const find = (vm: any): any => (vm.$options.name === 'HomeCardMenu' && vm.value) || (vm.$options.name === 'TileActions' && vm.open)
    ? vm
    : vm.$children.map(find).find(Boolean)
  const menu = find((document.querySelector('.v-application') as any).__vue__.$root)
  if (menu.$options.name === 'HomeCardMenu') menu._props.context = { ...menu.context, state: 'printing', controlBlocked: false }
  else menu._props.actions = [{ id: 'stop', label: 'Stop print…', icon: '', danger: true }, ...menu.actions]
})

for (const [view, opens] of [['cards', 'downwards'], ['list', 'downwards'], ['list', 'upwards']] as const) {
  test(`${view}, opening ${opens}: "Stop print" appearing does not move Emergency stop in any frame`, async ({ page }) => {
    await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    await page.goto(`/?view=${view}`)
    await ready(page)
    await listed(page)
    await intoView(dots(page))
    if (opens === 'upwards') {
      const box = (await dots(page).boundingBox())!
      await page.setViewportSize({ width: page.viewportSize()!.width, height: Math.ceil(box.y + box.height + 6) })
    }
    await page.waitForTimeout(500)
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
    await startsPrinting(page)
    await expect(page.locator('.menuable__content__active:visible').getByRole('menuitem', { name: /^Stop print/ })).toBeAttached()
    await page.waitForTimeout(500)
    // The card's menu is held on the screen: scrolled, it stays where it is. The list's menu moves with the page for
    // now (KAN-13615): there only the new row is asked not to move it.
    if (view === 'cards') {
      await page.mouse.wheel(0, 120)
      await page.waitForTimeout(300)
    }
    const places: string[] = await page.evaluate(() => (window as any).__places)
    expect(places.length).toBeGreaterThan(10)
    expect([...new Set(places)]).toHaveLength(1)
  })
}

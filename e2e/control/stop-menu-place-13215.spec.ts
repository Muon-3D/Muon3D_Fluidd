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

/** Extra rows in the first list menu, before it opens. */
const moreRows = (page: Page, count: number) => page.evaluate(n => {
  const find = (vm: any): any => vm.$options.name === 'TileActions' ? vm : vm.$children.map(find).find(Boolean)
  const menu = find((document.querySelector('.v-application') as any).__vue__.$root)
  menu._props.actions = [...menu.actions, ...Array.from({ length: n }, (_, i) => ({ id: `extra-${i}`, label: `Extra ${i}`, icon: '' }))]
}, count)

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

for (const width of [320, 390, 1440]) {
  for (const view of ['cards', 'list']) {
    test.describe(`${view} at ${width} px, by a finger`, () => {
      test.use({ hasTouch: true })

      test('a double click, a double tap and a held press on the dots send nothing; a finger leaves the menu open', async ({ page }) => {
        await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
        await page.setViewportSize({ width, height: 800 })
        for (const how of ['double click', 'double tap', 'held press'] as const) {
          await page.goto(`/?view=${view}`)
          await ready(page)
          await dots(page).scrollIntoViewIfNeeded()
          await page.waitForTimeout(500)
          const box = (await dots(page).boundingBox())!
          const x = box.x + box.width / 2
          const y = box.y + box.height / 2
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
          // A mouse's double click may close the menu again (its second click on the dots); a finger's may not.
          if (how !== 'double click') await expect(entry(page), how).toBeVisible()
          await expect(notice(page), how).toHaveCount(0)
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
    await dots(page).scrollIntoViewIfNeeded()
    if (opens === 'upwards') {
      const box = (await dots(page).boundingBox())!
      await page.setViewportSize({ width: page.viewportSize()!.width, height: Math.ceil(box.y + box.height + 6) })
    }
    // The page can scroll, so the wheel below really moves it under the menu.
    await page.evaluate(() => {
      const room = document.createElement('div')
      room.style.height = '2000px'
      document.body.appendChild(room)
    })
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
    await expect(page.locator('[data-pinned]:has([data-action="estop"]):visible'), 'the menu is held on the screen').toHaveCount(1)
    await page.waitForTimeout(500)
    await startsPrinting(page)
    await expect(page.locator('.menuable__content__active:visible').getByRole('menuitem', { name: /^Stop print/ })).toBeAttached()
    await page.waitForTimeout(500)
    // Scrolled, it stays where it is.
    const before = await page.evaluate(() => window.scrollY)
    await page.mouse.wheel(0, 120)
    await page.waitForTimeout(300)
    expect(await page.evaluate(() => window.scrollY), 'the page scrolled').toBeGreaterThan(before)
    const places: string[] = await page.evaluate(() => (window as any).__places)
    expect(places.length).toBeGreaterThan(10)
    expect([...new Set(places)]).toHaveLength(1)
    // Still in the window and pressable where it is, also in a low window opening upwards.
    const size = page.viewportSize()!
    const box = (await entry(page).boundingBox())!
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.y + box.height).toBeLessThanOrEqual(size.height)
    expect(await entry(page).evaluate(el => {
      const r = el.getBoundingClientRect()
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
    }), 'nothing over the stop').toBe(true)
    // Closed, the page is free again: as long as its content, and nothing held.
    await page.keyboard.press('Escape')
    await expect(entry(page)).toHaveCount(0)
    await expect.poll(() => page.evaluate(() => [document.documentElement.style.minHeight, document.documentElement.style.overflowAnchor]), { message: 'the page is let go' }).toEqual(['', ''])
  })
}

for (const view of ['cards', 'list']) {
  test(`${view} at 320x800 with many rows: Emergency stop is in view without scrolling`, async ({ page }) => {
    await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    await page.setViewportSize({ width: 320, height: 800 })
    await page.goto(`/?view=${view}`)
    await ready(page)
    await dots(page).scrollIntoViewIfNeeded()
    await page.waitForTimeout(500)
    // More rows than fit under it, there before it opens and is held.
    if (view === 'list') await moreRows(page, 14)
    await dots(page).click()
    await expect(entry(page)).toBeVisible()
    if (view === 'list') await expect(page.locator('.menuable__content__active:visible').getByRole('menuitem', { name: 'Extra 13' })).toBeAttached()
    await page.waitForTimeout(300)
    const box = (await entry(page).boundingBox())!
    expect(box.y, 'top inside the window').toBeGreaterThanOrEqual(0)
    expect(box.y + box.height, 'bottom inside the window').toBeLessThanOrEqual(800)
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(320)
    // Another width closes it, and the page is free again.
    await page.setViewportSize({ width: 390, height: 800 })
    await expect(entry(page)).toHaveCount(0)
    await expect.poll(() => page.evaluate(() => [document.documentElement.style.minHeight, document.documentElement.style.overflowAnchor]), { message: 'the page is let go' }).toEqual(['', ''])
  })
}

for (const view of ['list', 'cards'] as const) {
  for (const [width, height] of [[390, 420], [1280, 360]]) {
    for (const where of ['top', 'bottom'] as const) {
      test(`${view}, a tall menu on a scrolled page at ${width}x${height}, its button near the ${where}: Emergency stop on the screen, one press sends`, async ({ page }) => {
        const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
        printer.state.answers['printer.emergency_stop'] = 'ok'
        await page.goto(`/?view=${view}`)
        await ready(page)
        await page.evaluate(() => {
          const room = document.createElement('div')
          room.style.height = '2000px'
          document.body.appendChild(room)
        })
        await page.setViewportSize({ width, height })
        // Many rows from the start: there before the menu opens and is held.
        if (view === 'list') await moreRows(page, 10)
        // The page scrolled so that the button stands near that edge of the window.
        await dots(page).evaluate((el, edge) => el.scrollIntoView({ block: edge === 'top' ? 'start' : 'end' }), where)
        await page.waitForTimeout(500)
        expect(await page.evaluate(() => window.scrollY), 'the page is scrolled').toBeGreaterThan(0)
        await dots(page).click()
        await expect(entry(page)).toBeVisible()
        await expect(page.locator('[data-pinned]:has([data-action="estop"]):visible')).toHaveCount(1)
        await page.waitForTimeout(300)
        const box = (await entry(page).boundingBox())!
        expect(box.y, 'top on the screen').toBeGreaterThanOrEqual(0)
        expect(box.y + box.height, 'bottom on the screen').toBeLessThanOrEqual(height)
        expect(await entry(page).evaluate(el => {
          const r = el.getBoundingClientRect()
          return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
        }), 'nothing over the stop').toBe(true)
        if (view === 'list') {
          // The last row is reached by scrolling inside the menu, and shows on the screen.
          const last = page.locator('.menuable__content__active:visible').getByRole('menuitem', { name: 'Extra 9' })
          await last.scrollIntoViewIfNeeded()
          const end = (await last.boundingBox())!
          expect(end.y + end.height, 'the last row on the screen').toBeLessThanOrEqual(height)
          expect(end.y).toBeGreaterThanOrEqual(0)
          // Scrolling inside left the stop where it is.
          expect((await entry(page).boundingBox())!.y).toBeCloseTo(box.y, 0)
        }
        // One press: one notice, and the stop went out.
        const sent = () => printer.calls.filter(c => c.method === 'printer.emergency_stop').length
        await entry(page).click()
        await expect(notice(page)).toHaveCount(1)
        await expect.poll(sent, { message: 'the stop went out' }).toBeGreaterThan(0)
      })
    }
  }
}

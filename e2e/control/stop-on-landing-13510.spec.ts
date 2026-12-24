/**
 * KAN-13510: the emergency stop answers a touch as the finger lands, once, also with another finger on the screen (a
 * browser makes no click then). A menu's button opens on landing only with another finger down, and the finger that
 * opened a menu never presses the stop in it.
 */
import type { Locator, Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { PRESETS, usePrinter } from './printer'
import { headerStop } from './stop-press'

test.use({ serviceWorkers: 'block', hasTouch: true })

type Finger = { id: number, x: number, y: number }

/** The fingers on the screen: each call says where all of them are now. */
async function fingers (page: Page) {
  const cdp = await page.context().newCDPSession(page)
  let down: number[] = []
  return async (...now: Finger[]) => {
    const type = !now.length ? 'touchEnd' : now.some(f => !down.includes(f.id)) ? 'touchStart' : 'touchMove'
    down = now.map(f => f.id)
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: now })
  }
}

async function at (id: number, target: Locator): Promise<Finger> {
  const box = (await target.boundingBox())!
  return { id, x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/** A finger resting on the middle of the page. */
const resting = (page: Page): Finger => ({ id: 1, x: page.viewportSize()!.width / 2, y: page.viewportSize()!.height / 2 })

async function printerAt (page: Page, path: string) {
  const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  printer.state.answers['printer.emergency_stop'] = 'ok'
  await page.goto(path)
  await ready(page)
  return () => printer.called('printer.emergency_stop').length
}

/** As many as `count`, and no more after the browser has had time to make a click. */
async function sent (page: Page, stops: () => number, count: number, message: string) {
  await expect.poll(stops, { message, timeout: 5000 }).toBe(count)
  await page.waitForTimeout(600)
  expect(stops(), message).toBe(count)
}

test.describe('the stop in the top bar', () => {
  async function bar (page: Page) {
    const stops = await printerAt(page, '/boxwood-367a/wifi')
    await expect(headerStop(page)).toBeVisible()
    return { stops, touch: await fingers(page), stop: await at(2, headerStop(page)) }
  }

  test('one finger: sent as it lands, and its lift adds nothing', async ({ page }) => {
    const { stops, touch, stop } = await bar(page)
    await touch(stop)
    await sent(page, stops, 1, 'as the finger lands')
    await touch()
    await sent(page, stops, 1, 'after it lifts')
  })

  test('a finger that slides off: sent once, and nothing is taken back', async ({ page }) => {
    const { stops, touch, stop } = await bar(page)
    await touch(stop)
    await sent(page, stops, 1, 'as the finger lands')
    await touch({ ...stop, x: stop.x - 150, y: stop.y + 250 })
    await touch()
    await sent(page, stops, 1, 'after it slid off and lifted')
  })

  test('a second finger while the first rests elsewhere', async ({ page }) => {
    const { stops, touch, stop } = await bar(page)
    await touch(resting(page))
    await touch(resting(page), stop)
    await sent(page, stops, 1, 'as the second finger lands')
    await touch(resting(page))
    await touch()
    await sent(page, stops, 1, 'after both lift')
  })

  test('two fingers zooming that land on the stop', async ({ page }) => {
    const { stops, touch, stop } = await bar(page)
    const other = resting(page)
    await touch(other, stop)
    await sent(page, stops, 1, 'as they land')
    await touch({ ...other, y: other.y + 60 }, { ...stop, x: stop.x - 40, y: stop.y - 10 })
    await touch()
    await sent(page, stops, 1, 'after both lift')
  })
})

const entry = (page: Page) => page.locator('.menuable__content__active:visible').getByRole('menuitem', { name: /^Emergency stop/ })

/** Opens with a second finger on `button`, lifts that finger over the stop, then presses the stop with a new one. */
async function throughMenu (page: Page, stops: () => number, button: Locator, stopEntry: Locator) {
  const touch = await fingers(page)
  const rest = resting(page)
  await touch(rest)
  await touch(rest, await at(2, button))
  await expect(stopEntry, 'the menu opens as the second finger lands').toBeVisible()
  await page.waitForTimeout(400)
  await touch(rest, await at(2, stopEntry))
  await touch(rest)
  await sent(page, stops, 0, 'the finger that opened the menu, lifted over the stop')
  await expect(stopEntry).toBeVisible()
  await touch(rest, await at(3, stopEntry))
  await sent(page, stops, 1, 'a new finger on the stop')
  await touch(rest)
  await touch()
  await sent(page, stops, 1, 'after both lift')
}

for (const view of ['cards', 'list']) {
  const dots = (page: Page) => page.getByRole('button', { name: /^(More actions for|Options for) / }).first()

  test(`${view}: the menu opened with a second finger, and its entry, one press`, async ({ page }) => {
    const stops = await printerAt(page, `/?view=${view}`)
    await dots(page).scrollIntoViewIfNeeded()
    await throughMenu(page, stops, dots(page), entry(page))
  })

  test(`${view}: one finger alone opens the menu as it lifts, and its entry sends as a finger lands`, async ({ page }) => {
    const stops = await printerAt(page, `/?view=${view}`)
    await dots(page).scrollIntoViewIfNeeded()
    const touch = await fingers(page)
    await touch(await at(1, dots(page)))
    await page.waitForTimeout(150)
    await expect(entry(page), 'not while the finger is down').toHaveCount(0)
    await touch()
    await expect(entry(page)).toBeVisible()
    await page.waitForTimeout(400)
    await touch(await at(2, entry(page)))
    await sent(page, stops, 1, 'as the finger lands on the entry')
    await touch()
    await sent(page, stops, 1, 'after it lifts')
  })
}

test('the account menu opened with a second finger, and its entry, one press', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the height is set here')
  await page.setViewportSize({ width: 900, height: 316 })
  const stops = await printerAt(page, '/settings/appearance')
  await throughMenu(page, stops, page.locator('.app-header [data-stop-menu]'), page.locator('[data-tid="estop"]:visible'))
})

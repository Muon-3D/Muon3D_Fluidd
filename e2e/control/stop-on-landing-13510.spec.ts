/**
 * KAN-13510: the emergency stop answers a touch as the finger lands, once, also with another finger on the screen (a
 * browser makes no click then). A menu's button opens on landing only with another finger down, and the finger that
 * opened a menu never presses the stop in it.
 */
import type { Locator, Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { PRESETS, usePrinter } from './printer'
import { headerStop } from './stop-press'
import { CONSOLE } from '../fakes/console'

test.use({ serviceWorkers: 'block', hasTouch: true })

type Finger = { id: number, x: number, y: number }

/** The fingers on the screen: each call says where all of them are now. */
async function fingers (page: Page) {
  const cdp = await page.context().newCDPSession(page)
  let down: number[] = []
  const touch = async (...now: Finger[]) => {
    const type = !now.length ? 'touchEnd' : now.some(f => !down.includes(f.id)) ? 'touchStart' : 'touchMove'
    down = now.map(f => f.id)
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: now })
  }
  /** The system takes the touches back. Only the session that put a finger down can cancel it. */
  const cancel = async () => {
    down = []
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] })
  }
  return Object.assign(touch, { cancel })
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

/**
 * The printers have arrived and stand still: a card can be drawn anew while a printer is still being found (KAN-13615),
 * so its buttons are taken only after that.
 */
async function listed (page: Page, first: Locator) {
  await expect(first).toBeVisible()
  await expect(page.getByText(/Looking for it on this network/)).toHaveCount(0)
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

  test('two fingers zooming, both on the stop: one press; the next landing is a new one', async ({ page }) => {
    const { stops, touch, stop } = await bar(page)
    const left = { ...stop, x: stop.x - 8 }
    const right = { ...stop, id: 3, x: stop.x + 8 }
    await touch(left)
    await touch(left, right)
    await sent(page, stops, 1, 'as both land on the stop')
    await touch({ ...left, x: left.x - 60 }, { ...right, x: right.x + 10, y: right.y + 60 })
    await touch()
    await sent(page, stops, 1, 'after both lift')
    await touch({ ...stop, id: 4 })
    await sent(page, stops, 2, 'a new finger, once all had lifted')
    await touch()
  })

  test('a finger that slid off and is still down: the next one to land sends', async ({ page }) => {
    const { stops, touch, stop } = await bar(page)
    const gone = { ...stop, x: stop.x - 150, y: stop.y + 250 }
    await touch(stop)
    await touch(gone)
    await sent(page, stops, 1, 'after it slid off')
    await touch(gone, { ...stop, id: 3 })
    await sent(page, stops, 2, 'as the second finger lands')
    await touch()
    await sent(page, stops, 2, 'after both lift')
  })

  test('a touch the system cancelled holds nothing back', async ({ page }) => {
    const { stops, touch, stop } = await bar(page)
    await touch(stop)
    await sent(page, stops, 1, 'as the finger lands')
    await touch.cancel()
    const again = await fingers(page)
    await again(resting(page))
    await again(resting(page), stop)
    await sent(page, stops, 2, 'a new landing after the cancelled one')
    await again()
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
    await listed(page, dots(page))
    await dots(page).scrollIntoViewIfNeeded()
    await throughMenu(page, stops, dots(page), entry(page))
  })

  test(`${view}: one finger alone opens the menu as it lifts, and its entry sends as a finger lands`, async ({ page }) => {
    const stops = await printerAt(page, `/?view=${view}`)
    await listed(page, dots(page))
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

test.describe('a card\'s menu that lies over another printer\'s card', () => {
  test.use({ signedIn: true })

  const printer = (id: string, name: string) => ({ id, name, online: true, model: 'M1', state: 'idle', role: 'owner' })
  const IDS: Record<string, string> = { 'Alder M1': 'aaaa1111', 'Birch M1': 'bbbb2222', 'Cedar M1': 'cccc3333' }

  /** Every width and card, until a card's menu has its stop over another printer's card: that card's name, the one under it, and the spot. */
  async function overAnother (page: Page) {
    const dots = page.locator('.hcard__more')
    const seen: string[] = []
    for (const [width, height] of [[320, 568], [390, 844], [600, 700], [900, 600], [1280, 720], [1280, 420]]) {
      await page.setViewportSize({ width, height })
      await page.waitForTimeout(300)
      for (let i = 0; i < await dots.count(); i++) {
        await dots.nth(i).scrollIntoViewIfNeeded()
        await dots.nth(i).click()
        await expect(entry(page)).toBeVisible()
        await page.waitForTimeout(400)
        const spot = await at(1, entry(page))
        const found = await dots.nth(i).evaluate((own, { x, y }) => {
          const name = (el: Element | null | undefined) => el?.querySelector('.hcard__more')?.getAttribute('aria-label')?.replace(/^More actions for /, '') ?? null
          const mine = own.closest('.hcard')
          const under = document.elementsFromPoint(x, y).find(el => !el.closest('.menuable__content__active'))?.closest('.hcard')
          return { mine: name(mine), under: under && under !== mine ? name(under) : null }
        }, spot)
        seen.push(`${width}x${height} ${found.mine}: ${found.under ?? '-'}`)
        // A card of the account's own printers, not the page's own printer (its card may be in the grid too).
        if (found.mine && IDS[found.mine] && found.under) return { ...found, spot, seen }
        await page.keyboard.press('Escape')
        // Gone before the next card's button is pressed.
        await expect(page.locator('.home-card-menu')).toHaveCount(0)
      }
    }
    return { mine: null, under: null, spot: null, seen }
  }

  /** The account printers, the grant routes, and a record of which printer each stop was asked for. */
  async function accountCards (page: Page, account: { printers: unknown[] }) {
    account.printers = Object.entries(IDS).map(([name, id]) => printer(id, name))
    // Muon3D's own way to an account printer: the grant it asks for names the printer the stop is for.
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
    await page.route(`${CONSOLE}/v1/config`, route => route.fulfill({ headers: cors, json: { relay_url: 'https://relay.e2e.test', orchestrator_id: 'e2e', authority_key: 'e2e' } }))
    // Refused, not "try later": the cards' own asks in the background end, and are not asked again (a 503 is).
    await page.route(`${CONSOLE}/v1/printers/*/access`, route => route.fulfill({ status: 403, headers: cors, json: {} }))
    const stops = await printerAt(page, '/?view=cards')
    const asked: string[] = []
    page.on('request', request => {
      const id = new URL(request.url()).pathname.match(/\/v1\/printers\/([^/]+)\/access$/)?.[1]
      if (id) asked.push(id)
    })
    for (const name of Object.keys(IDS)) await expect(page.getByRole('button', { name: `More actions for ${name}` })).toBeAttached()
    await listed(page, page.getByRole('button', { name: 'More actions for Birch M1' }))
    // Quiet: a whole second with no ask for a grant, so that what is asked after the press is the press's own.
    await expect.poll(async () => {
      const before = asked.length
      await page.waitForTimeout(1000)
      return asked.length === before
    }, { message: 'the background asks for grants have ended', timeout: 20_000 }).toBe(true)
    return { stops, asked }
  }

  /** One finger on the open menu's stop at `spot`: one press, made by Control, for `mine` only, and never for `under`. */
  async function oneFinger (page: Page, { stops, asked }: Awaited<ReturnType<typeof accountCards>>, spot: Finger, mine: string, under: string | null) {
    await page.evaluate(() => {
      const clicks: boolean[] = (window as any).__clicks = []
      document.addEventListener('click', event => { clicks.push(event.isTrusted) }, true)
    })
    const url = page.url()
    // Only what this press asks for: opening the menus before may have asked already.
    asked.length = 0
    const touch = await fingers(page)
    await touch(spot)
    await expect(entry(page), 'the menu closes as the finger lands').toHaveCount(0)
    await page.waitForTimeout(100)
    await touch()
    await page.waitForTimeout(1000)
    // One press, made by Control as the finger landed; no click of the browser's own anywhere.
    expect(await page.evaluate(() => (window as any).__clicks)).toEqual([false])
    // Exactly one stop, for the printer whose menu it was; none for the card under it, nor for this page's own printer.
    await expect(page.getByTestId('stop-notice')).toHaveCount(1)
    await expect(page.getByTestId('stop-notice')).toContainText(mine.split(' ')[0])
    // The stop's own asks for a grant, for that printer only. Refused, its way is tried again within the press, so it
    // may ask more than once; it never asks for another printer.
    await expect.poll(() => asked.length, { message: `asked for ${mine}` }).toBeGreaterThan(0)
    await page.waitForTimeout(600)
    expect(new Set(asked), `only ${mine}, never ${under ?? 'another printer'}`).toEqual(new Set([IDS[mine]]))
    expect(stops()).toBeLessThanOrEqual(1)
    expect(page.url()).toBe(url)
    await expect(page.locator('.v-dialog--active, .menuable__content__active:visible')).toHaveCount(0)
  }

  // The menu is gone as the finger lands: the browser's own click after the lift would press what lay under it.
  test('over another card, where a size has one: one finger on its stop is one press, for that printer only, and nothing under the menu is pressed or opened', async ({ page, account }) => {
    test.setTimeout(150_000)
    const cards = await accountCards(page, account)
    // Narrow cards side by side, so that a card's menu, which opens beside its dots, lies over the card next to it.
    await page.addStyleTag({ content: '.printer-tile-grid, .printer-tile-grid * { --tile-min: 110px !important; }' })
    const found = await overAnother(page)
    expect(found.spot, `a menu's stop over another card (looked at: ${found.seen.join('; ')})`).not.toBeNull()
    await oneFinger(page, cards, found.spot!, found.mine!, found.under)
  })

  test('one finger on a card\'s stop (the middle one): one press, for that printer only', async ({ page, account }) => {
    const cards = await accountCards(page, account)
    const birch = page.getByRole('button', { name: 'More actions for Birch M1' })
    await birch.scrollIntoViewIfNeeded()
    await birch.click()
    await expect(entry(page)).toBeVisible()
    await page.waitForTimeout(400)
    await oneFinger(page, cards, await at(1, entry(page)), 'Birch M1', null)
  })
})

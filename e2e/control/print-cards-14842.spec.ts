/**
 * KAN-14842: the four cards at the top of All printers. Their links and words stand at once and keep their size, their
 * pictures move only while every printer is known to be doing nothing, and they never come between a finger and a stop.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { cardsStill } from './cards-still'
import { chooseTheme } from './choose-theme'
import { PRESETS, overlay, usePrinter } from './printer'

test.use({ serviceWorkers: 'block' })

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
const PRETEND = { name: 'Ash M1', id: 'a1'.repeat(32), at: '192.168.1.11' }

/**
 * All printers with this tab's own printer and one more on this network, which answers who it is, what it is doing and a
 * stop. `said` is when each stop arrived at it.
 */
async function printers (page: Page, doing: { state?: string, target?: number } = {}) {
  const own = await usePrinter(page, overlay(PRESETS.idleHomed(), {
    extruder: { temperature: 23, target: 0 }, heater_bed: { temperature: 23, target: 0 }
  }), { ticks: false })
  own.state.answers['printer.emergency_stop'] = 'ok'
  // This tab's printer is read by plain requests too: the mock answers those mid-print, so say what its socket says.
  await page.route('**/printer/objects/query**', route => route.fulfill({
    headers: CORS,
    json: { result: { status: { webhooks: { state: 'ready' }, print_stats: { state: 'standby', filename: '' }, extruder: { temperature: 23, target: 0 }, heater_bed: { temperature: 23, target: 0 } } } }
  }))
  const said: number[] = []
  await page.route('**/v1/links/nearby', route => route.fulfill({
    headers: CORS,
    json: { printers: [{ printer_id: PRETEND.id, name: PRETEND.name, model: 'M1', linked: false, access: 'open', local_addrs: [PRETEND.at] }] }
  }))
  await page.route(`http://${PRETEND.at}/**`, route => {
    const path = new URL(route.request().url()).pathname
    const json = (body: unknown) => route.fulfill({ json: body, headers: CORS })
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    if (path === '/server/muon/identity') return json({ endpoint_id: PRETEND.id, name: PRETEND.name, display: PRETEND.name })
    if (path === '/printer/emergency_stop') {
      said.push(Date.now())
      return json({ result: 'ok' })
    }
    if (path !== '/printer/objects/query') return route.abort()
    return json({
      result: {
        status: {
          webhooks: { state: 'ready' },
          print_stats: { state: doing.state ?? 'standby', filename: '' },
          extruder: { temperature: 23, target: doing.target ?? 0 },
          heater_bed: { temperature: 23, target: 0 }
        }
      }
    })
  })
  return { own, said }
}

async function open (page: Page) {
  await page.goto('/')
  await ready(page)
  await expect(page.getByTestId('print-cards')).toBeVisible()
}
const deck = (page: Page) => page.locator('.print-cards__deck')
const drawn = (page: Page) => expect(page.getByTestId('print-cards')).toHaveAttribute('data-drawn', '', { timeout: 60_000 })
const journey = (page: Page) => expect(deck(page)).toHaveAttribute('data-playing', 'journey', { timeout: 60_000 })
const rest = (page: Page) => expect(deck(page)).not.toHaveAttribute('data-playing', /.*/, { timeout: 20_000 })

/** Counts the frames the cards ask for: their own callback is named `frame`. */
function countFrames (page: Page) {
  return page.addInitScript(() => {
    const ask = window.requestAnimationFrame.bind(window)
    ;(window as any).__frames = 0
    window.requestAnimationFrame = callback => {
      if (callback.name === 'frame' && document.querySelector('.print-cards')) (window as any).__frames++
      return ask(callback)
    }
  })
}
const frames = (page: Page) => page.evaluate(() => (window as any).__frames as number)

const layout = (page: Page) => page.evaluate(() => {
  const box = (el: Element) => el.getBoundingClientRect()
  const cards = [...document.querySelectorAll('.print-card')].map(box)
  const deck = box(document.querySelector('.print-cards__deck')!)
  const overlap = (a: DOMRect, b: DOMRect) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5
  return {
    height: Math.round(deck.height),
    overlaps: cards.some((a, i) => cards.some((b, j) => i < j && overlap(a, b))),
    outside: cards.some(c => c.left < deck.left - 0.5 || c.right > deck.right + 0.5 || c.bottom > deck.bottom + 0.5),
    sideways: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    aboveHeading: deck.bottom <= box(document.querySelector('[data-tid="page-title"]')!).top,
    // Nothing of the pictures reaches past its own card, and none of it takes a press.
    canvases: [...document.querySelectorAll('.print-card')].every(card => {
      const a = box(card)
      const c = box(card.querySelector('canvas')!)
      if (!c.width) return true // shrunk: not drawn at all
      return getComputedStyle(card.querySelector('canvas')!).pointerEvents === 'none' &&
        getComputedStyle(card).overflow === 'hidden' && c.left >= a.left - 0.5 && c.right <= a.right + 0.5
    })
  }
})

for (const width of [320, 390, 768, 1440]) {
  test(`at ${width} px the cards fit, at full size and shrunk, and shrunk is remembered`, async ({ page, isMobile }) => {
    test.skip(isMobile, 'the widths are set here')
    await page.setViewportSize({ width, height: 900 })
    await printers(page)
    await open(page)
    await drawn(page)
    const fit = { overlaps: false, outside: false, sideways: false, aboveHeading: true, canvases: true }
    expect(await layout(page)).toEqual({ ...fit, height: width < 760 ? 152 : 156 })
    const button = page.getByTestId('links-size')
    await expect(button).toHaveAccessibleName('Shrink links')
    await button.click()
    expect(await layout(page)).toEqual({ ...fit, height: 44 })
    await expect(deck(page)).not.toHaveAttribute('data-playing', /.*/)
    await page.reload()
    await ready(page)
    await expect(button).toHaveAccessibleName('Expand links')
    expect((await layout(page)).height).toBe(44)
    await button.click()
    await drawn(page)
    expect((await layout(page)).height).toBe(width < 760 ? 152 : 156)
  })
}

test('a low page gets the row of links, keeps it while only the height changes, and chooses again at a new width', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the sizes are set here')
  await page.setViewportSize({ width: 320, height: 568 })
  await printers(page)
  await open(page)
  const links = page.locator('.print-card')
  /** All four, each high enough for a finger, and nothing over it. */
  const reachable = async () => {
    await expect(links).toHaveCount(4)
    for (const link of await links.all()) {
      await link.scrollIntoViewIfNeeded()
      expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44)
      expect(await link.evaluate(el => {
        const r = el.getBoundingClientRect()
        return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
      })).toBe(true)
    }
    await page.evaluate(() => window.scrollTo(0, 0))
  }
  const size = async (width: number, height: number, small: boolean) => {
    await page.setViewportSize({ width, height })
    await page.waitForTimeout(300)
    await expect(page.locator('.print-cards[data-small]')).toHaveCount(small ? 1 : 0)
  }
  const heading = () => page.getByTestId('page-title').boundingBox()

  await size(320, 568, true)
  await expect(page.getByTestId('links-size')).toHaveCount(0)
  await reachable()
  const before = await heading()
  await size(320, 800, true)
  expect(await heading()).toEqual(before)

  await size(390, 844, false)
  await expect(page.getByTestId('links-size')).toBeVisible()
  await reachable()
  await size(844, 390, true)
  await size(844, 800, true)
})

test('the pictures take their place without moving the page, play once, and then ask for no frame', async ({ page }) => {
  await countFrames(page)
  await printers(page)
  await open(page)
  const title = () => page.getByTestId('page-title').boundingBox()
  const before = await title()
  await drawn(page)
  expect(await title()).toEqual(before)
  await journey(page)
  await rest(page)
  const at = await frames(page)
  expect(at).toBeGreaterThan(100)
  await page.waitForTimeout(4000)
  expect(await frames(page)).toBe(at)
})

test('pointing at a card plays its own scene', async ({ page, isMobile }) => {
  test.skip(isMobile, 'no pointer to rest on a phone')
  await printers(page)
  await open(page)
  await journey(page)
  await rest(page)
  await page.getByTestId('print-card-slice').hover()
  await expect(deck(page)).toHaveAttribute('data-playing', 'slice')
  await page.mouse.move(2, 2)
  await rest(page)
})

test('a middle click opens a card\'s place in a tab of its own', async ({ page, context, isMobile }) => {
  test.skip(isMobile, 'a phone has no middle button')
  await printers(page)
  await context.route('https://design.muon3d.com/**', route => route.fulfill({ contentType: 'text/html', body: '<title>Design</title>' }))
  await open(page)
  const [tab] = await Promise.all([context.waitForEvent('page'), page.getByTestId('print-card-design').click({ button: 'middle' })])
  await expect(tab).toHaveURL('https://design.muon3d.com/')
  await expect(page).toHaveURL(/\/$/)
})

for (const [what, doing] of [['prints', { state: 'printing' }], ['heats', { target: 210 }]] as const) {
  test(`while a printer ${what}, nothing moves`, async ({ page, isMobile }) => {
    await countFrames(page)
    await printers(page, doing)
    await open(page)
    await drawn(page)
    await page.waitForTimeout(6000)
    if (isMobile) await page.getByTestId('print-card-slice').dispatchEvent('pointerdown', { pointerType: 'touch' })
    else await page.getByTestId('print-card-slice').hover()
    await page.waitForTimeout(500)
    expect(await frames(page)).toBe(0)
    await noLine(page)
  })
}

test('with reduced motion: the still picture, and no line', async ({ page }) => {
  await countFrames(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await printers(page)
  await open(page)
  await drawn(page)
  await page.waitForTimeout(5000)
  expect(await frames(page)).toBe(0)
  await noLine(page)
})

/** Nothing joins the cards: the only drawings outside the pictures are each card's own two small signs. */
async function noLine (page: Page) {
  await expect(page.locator('.print-cards__route, .print-cards [data-route]')).toHaveCount(0)
  await expect(page.locator('.print-cards svg:not(.print-card svg)')).toHaveCount(0)
}

for (const theme of ['dark', 'light'] as const) {
  test(`no line joins the cards, at rest, pointed at or focused, at any width or shrunk (${theme})`, async ({ page, isMobile }) => {
    test.skip(isMobile, 'the widths are set here')
    await page.emulateMedia({ colorScheme: theme })
    await printers(page)
    await open(page)
    if (theme === 'light') await chooseTheme(page, 'light')
    await drawn(page)
    for (const width of [320, 390, 768, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 })
      await noLine(page)
      await page.getByTestId('print-card-design').hover()
      await noLine(page)
      await page.getByTestId('print-card-discover').focus()
      for (const next of ['design', 'slice', 'library']) {
        await page.keyboard.press('Tab')
        await expect(page.getByTestId(`print-card-${next}`)).toBeFocused()
      }
      await noLine(page)
    }
    await page.getByTestId('links-size').click()
    await noLine(page)
  })
}

/** Presses the pretend printer's stop from its three dots while the journey runs, and times it to the printer. */
async function stopWhilePlaying (page: Page, said: number[]) {
  await cardsStill(page)
  const dots = page.locator(`.printer-more[aria-label$=" ${PRETEND.name}"]`).first()
  await dots.scrollIntoViewIfNeeded()
  await page.evaluate(() => window.scrollTo(0, 0))
  await journey(page)
  await page.waitForTimeout(1200)
  await expect(deck(page)).toHaveAttribute('data-playing', 'journey')
  await dots.click()
  const stop = page.locator('.menuable__content__active:visible').getByRole('menuitem', { name: /^Emergency stop/ })
  await expect(stop).toBeVisible()
  expect(await stop.evaluate(el => {
    const r = el.getBoundingClientRect()
    return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
  })).toBe(true)
  const pressed = Date.now()
  await stop.click()
  await expect.poll(() => said.length, { intervals: [5] }).toBeGreaterThan(0)
  expect(said[0] - pressed).toBeLessThan(500)
  console.log(`[cards] stop sent ${said[0] - pressed} ms after the press`)
  await expect(deck(page)).not.toHaveAttribute('data-playing', /.*/)
}

test('the stop in a card\'s menu, pressed while the journey runs, reaches the printer within half a second', async ({ page }) => {
  const { said } = await printers(page)
  await open(page)
  await stopWhilePlaying(page, said)
})

test.describe('with a printer on the account that is switched off', () => {
  // No home network to search but the pretend printer's: a printer that is off counts once the search has ended.
  test.use({ signedIn: true, homeNetwork: 'own' })

  test('the cards play once all the same, and a stop pressed meanwhile arrives at once', async ({ page, account }) => {
    account.printers = [{ id: 'e5'.repeat(32), name: 'Elm M1', model: 'M1', state: 'offline', online: false, role: 'owner', shared: false, last_seen_at: null }]
    await countFrames(page)
    const { said } = await printers(page)
    await open(page)
    await expect(page.getByText('Elm M1').first()).toBeAttached()
    await expect(page.getByText(/Offline/).first()).toBeAttached()
    await stopWhilePlaying(page, said)
    // Once: the journey is not started again, however the printers are read after this.
    await page.keyboard.press('Escape')
    const at = await frames(page)
    await page.waitForTimeout(4000)
    expect(await frames(page)).toBe(at)
  })
})

// Pictures for review, not a check: PRINT_CARDS_SHOTS=<folder>.
test('pictures', async ({ page, isMobile }) => {
  const folder = process.env.PRINT_CARDS_SHOTS
  test.skip(!folder, 'asked for by name')
  await printers(page)
  for (const theme of ['dark', 'light'] as const) {
    await open(page)
    await chooseTheme(page, theme)
    await page.reload()
    await ready(page)
    await drawn(page)
    await cardsStill(page)
    await journey(page)
    await rest(page)
    await page.screenshot({ path: `${folder}/cards-${isMobile ? 390 : 1440}-${theme}.png` })
  }
})

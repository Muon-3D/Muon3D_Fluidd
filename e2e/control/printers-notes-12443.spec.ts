/** KAN-12443, Jack's notes of 21 December on the printers page: what is counted, how the rows fill, what comes first. */
import { readFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { CONSOLE } from '../fakes/console'

test.use({ serviceWorkers: 'block' })

const FOUND = 'cd'.repeat(32)
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }

const nearby = (page: Page, id: string, name: string) => page.route('**/v1/links/nearby', route => route.fulfill({
  headers: cors,
  json: { printers: [{ printer_id: id, name, model: 'M1', linked: false, local_addrs: ['192.168.1.45'] }] }
}))

/** No printer of the page's own: nothing is saved in this browser. */
const noSaved = (page: Page) => page.route('**/config.json', route => {
  const config = JSON.parse(readFileSync(new URL('../../public/config.json', import.meta.url), 'utf8'))
  config.blacklist = [...(config.blacklist ?? []), 'localhost', '127.0.0.1']
  config.endpoints = []
  return route.fulfill({ json: config })
})

const printer = (id: string, name: string, online = true) => ({ id, name, model: 'M1', version: '1', online, state: online ? 'idle' : 'offline', role: 'owner', shared: false, linked_at: 1, last_seen: Math.floor(Date.now() / 1000) - (online ? 0 : 7200) })

/** The printer has said who it is at an address it is known by here, as the page notes it. */
const answersHere = (page: Page, id: string) => page.evaluate(async id => {
  const tries = await import(/* @vite-ignore */ '/src/services/muon-cloud/secure-tries.ts' as string)
  tries.noteHere(id, 'yes')
}, id)

test.beforeEach(async ({ page }) => {
  await page.route(/^http:\/\/(?:192\.168\.|10\.)/, route => route.abort())
})

test.describe('signed in', () => {
  test.use({ signedIn: true })

  // KAN-14831, Jack on 29 December of one the service listed: "it shouldn't show it as online when it isn't".
  test('the filters count every printer on the page, and Online includes one nearby as soon as it has answered', async ({ page, account }) => {
    await noSaved(page)
    await nearby(page, FOUND, 'Ferret')
    account.printers = [printer('p-maple', 'Maple', false)] as never
    await page.goto('/')
    await ready(page)
    await expect(page.getByTestId('found')).toContainText('Ferret')
    await expect(page.getByTestId('strip-all')).toHaveText('All · 2')
    await expect(page.getByTestId('strip-online')).toHaveText('0 online')
    await answersHere(page, FOUND)
    await expect(page.getByTestId('strip-online')).toHaveText('1 online')
    // A screen reader hears the same number.
    await expect(page.getByTestId('printers-summary')).toHaveText(/^\s*2 printers · /)
    await page.getByTestId('strip-online').click()
    await expect(page.getByTestId('found')).toContainText('Ferret')
    await expect(page.locator('[data-tid^="printer-tile-"]').filter({ hasText: 'Maple' })).toHaveCount(0)
  })

  // Ruled on 29 December (KAN-14831): "'Offline, last seen N min ago' stays when the console loses a printer". That the service
  // lists it behind the same internet connection is no reading of it. An answer here is.
  test('a printer the account calls offline keeps that and its time until it has answered here, and then never reads Offline', async ({ page, account }) => {
    await noSaved(page)
    await nearby(page, 'p-maple', 'Maple')
    account.printers = [printer('p-maple', 'Maple', false)] as never
    await page.goto('/')
    await ready(page)
    const card = page.locator('[data-tid^="printer-tile-"]').filter({ hasText: 'Maple' })
    await expect(card).toContainText(/Offline\s+Last seen 2 h ago/)
    await expect(card).not.toContainText('On this network')
    await answersHere(page, 'p-maple')
    await expect(card).toContainText('On this network')
    await expect(card).not.toContainText(/offline/i)
    await expect(page.getByTestId('strip-offline')).toHaveCount(0)
  })

  test('a group heading is one line with the hint too, and a short name is not cut for it', async ({ page, account, isMobile }) => {
    test.skip(isMobile, 'a phone has one column and no hint')
    await noSaved(page)
    account.printers = [printer('p-ash', 'Ash')] as never
    const long = 'The long classroom at the back of the building'
    await page.route(`${CONSOLE}/v1/fleet/layout`, route => route.request().method() === 'OPTIONS'
      ? route.fulfill({ status: 204, headers: cors })
      : route.fulfill({ headers: cors, json: { layout: { groups: [{ id: 'f', name: 'Full', printers: ['p-ash'] }, { id: 'e', name: 'Spare room', printers: [] }, { id: 'l', name: long, printers: [] }] } } }))
    await page.goto('/')
    await ready(page)
    for (const id of ['e', 'l']) {
      const head = page.getByTestId(`group-${id}`).locator('.psec__head')
      await expect(head).toBeVisible()
      // One line: as high as the button in it, never two lines of text.
      await expect.poll(async () => (await head.boundingBox())!.height).toBeLessThanOrEqual(44)
    }
    const cut = (tid: string) => page.getByTestId(tid).locator('.printers__group-name').evaluate(el => el.scrollWidth > el.clientWidth)
    expect(await cut('group-e')).toBe(false)
    await expect(page.getByTestId('group-l').locator('.printers__group-name')).toHaveAttribute('title', long)
  })

  test('a small group fills the room left in the first row, and Tab follows what is seen', async ({ page, account, isMobile }) => {
    test.skip(isMobile, 'a phone has one column')
    await noSaved(page)
    const ids = ['a1', 'a2', 'a3', 'a4', 'b1', 'b2', 'c1']
    account.printers = ids.map(id => printer(`p-${id}`, `M1 ${id}`)) as never
    // One name is far too long for a one-card column: it is cut short, the cards still start level.
    const group = (name: string) => ({ id: name, name: name === 'c' ? 'The long classroom at the back of the building' : name, printers: ids.filter(id => id.startsWith(name)).map(id => `p-${id}`) })
    await page.route(`${CONSOLE}/v1/fleet/layout`, route => route.request().method() === 'OPTIONS'
      ? route.fulfill({ status: 204, headers: cors })
      : route.fulfill({ headers: cors, json: { layout: { groups: [group('a'), group('b'), group('c')] } } }))
    await page.goto('/')
    await ready(page)
    await expect(page.getByTestId('group-c')).toBeVisible()
    // The home cards take the place of the first tiles a moment after the page: measure once they stand.
    await expect(page.locator('article[data-tid^="printer-tile-"]')).toHaveCount(ids.length)
    // Five columns at this width: a (4) and c (1) share the first row, b (2) starts the next.
    // NaN while the groups are still moving into place: the poll reads again.
    const top = async (id: string) => (await page.getByTestId(`group-${id}`).boundingBox())?.y ?? NaN
    await expect.poll(async () => await top('c') - await top('a')).toBe(0)
    // And their cards line up: a one-card group has no hint to wrap under its name.
    const card = async (id: string) => (await page.getByTestId(`group-${id}`).locator('[data-tid^="printer-tile-"]').first().boundingBox())!.y
    expect(Math.abs(await card('c') - await card('a'))).toBeLessThanOrEqual(2)
    expect(await top('b')).toBeGreaterThan(await top('a'))
    const drawn = await page.locator('[data-tid^="group-"]').evaluateAll(all => all.map(el => el.getAttribute('data-tid')))
    expect(drawn).toEqual(['group-a', 'group-c', 'group-b'])
  })
})

test('signed out on a phone, what was found nearby comes first and the sign-in hint is a small card under it', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'the phone size')
  await noSaved(page)
  await nearby(page, FOUND, 'Ferret')
  await page.goto('/')
  await ready(page)
  const found = page.getByTestId('found')
  await expect(found).toContainText('Ferret')
  const hint = page.getByTestId('printer-ghost-card')
  await expect(hint).toBeVisible()
  const foundBox = (await found.boundingBox())!
  const hintBox = (await hint.boundingBox())!
  expect(hintBox.y).toBeGreaterThanOrEqual(foundBox.y + foundBox.height)
  expect(hintBox.height).toBeLessThan(200)
})

test('no Scan for printers, printer search or Add printer button on the page', async ({ page }) => {
  await nearby(page, FOUND, 'Ferret')
  await page.goto('/')
  await ready(page)
  await expect(page.getByTestId('found')).toContainText('Ferret')
  await expect(page.getByRole('button', { name: /^(Scan for printers|Add printer)$/i })).toHaveCount(0)
  await expect(page.getByPlaceholder('Search printers', { exact: true })).toHaveCount(0)
})

/** Jack, 23 December: the sign-in card "should never come before a printer". */
for (const width of [390, 768, 1440, 1900]) {
  test(`at ${width} px the sign-in card comes after the last printer, also when one appears later`, async ({ page, isMobile }) => {
    test.skip(isMobile, 'the widths are set here')
    await page.setViewportSize({ width, height: 900 })
    let found = false
    await page.route('**/v1/links/nearby', route => route.fulfill({
      headers: cors,
      json: { printers: found ? [{ printer_id: FOUND, name: 'Ferret', model: 'M1', linked: false, local_addrs: ['192.168.1.45'] }] : [] }
    }))
    await page.goto('/')
    await ready(page)
    const hint = page.getByTestId('printer-ghost-card')
    const cards = page.locator('article[data-tid^="printer-tile-"]')
    /** Every printer card is above the hint, or left of it on its row, and before it for Tab. */
    const afterEveryPrinter = async () => hint.evaluate(card => {
      const h = card.getBoundingClientRect()
      return [...document.querySelectorAll('article[data-tid^="printer-tile-"]')].every(el => {
        const c = el.getBoundingClientRect()
        const seen = h.top >= c.bottom - 1 || (h.left >= c.right - 1 && h.bottom > c.top)
        return seen && !!(el.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING)
      })
    })
    await expect(cards).toHaveCount(1)
    await expect.poll(afterEveryPrinter).toBe(true)

    found = true
    await page.evaluate(async () => {
      const { refreshCloudNearby } = await import(/* @vite-ignore */ '/src/services/muon-cloud/discovery.ts' as string)
      await refreshCloudNearby()
    })
    await expect(cards).toHaveCount(2)
    await expect.poll(afterEveryPrinter).toBe(true)
  })
}

test.describe('signed in, a group with no printer', () => {
  test.use({ signedIn: true })

  test('its drop card comes after the last printer', async ({ page, account }) => {
    await noSaved(page)
    account.printers = [printer('p-elm', 'Elm')] as never
    await page.route(`${CONSOLE}/v1/fleet/layout`, route => route.request().method() === 'OPTIONS'
      ? route.fulfill({ status: 204, headers: cors })
      : route.fulfill({ headers: cors, json: { layout: { groups: [{ id: 'e', name: 'Empty', printers: [] }, { id: 'f', name: 'Full', printers: ['p-elm'] }] } } }))
    await page.goto('/')
    await ready(page)
    await expect(page.getByTestId('group-e')).toBeVisible()
    await expect.poll(() => page.locator('[data-tid^="group-"]').evaluateAll(all => all.map(el => el.getAttribute('data-tid')))).toEqual(['group-f', 'group-e'])
  })
})

test('cards beside each other start level with the sign-in card, whatever the headings say', async ({ page, isMobile }) => {
  test.skip(isMobile, 'a phone has one column')
  await nearby(page, FOUND, 'Ferret')
  await page.goto('/')
  await ready(page)
  await expect(page.getByTestId('found')).toContainText('Ferret')
  const tops = () => page.evaluate(() => [...document.querySelectorAll('article[data-tid^="printer-tile-"], [data-tid="printer-ghost-card"]')].map(el => Math.round(el.getBoundingClientRect().top)))
  await expect.poll(async () => { const t = await tops(); return t.length === 3 ? Math.max(...t) - Math.min(...t) : Infinity }).toBeLessThanOrEqual(2)
})

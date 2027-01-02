/**
 * KAN-6743 (Jack, 25 Nov): connecting locally showed no spinner like Bluetooth does, and the All printers tile
 * stayed on a grey "Connecting" although the printer was connected.
 *
 * - The tile shows its spinner from the click until the printer is connected or the try failed over the secure name;
 *   over the address its page says that it is opening (a delayed answer holds the connect open, so there is something
 *   to wait on).
 * - A browser that already holds other saved printers never adds the printer opened in place to its saved list;
 *   the tile then took the account's status read (none) and stayed on Connecting. Both specs run with such a list.
 *
 * The page is served at an https origin the way connect-direct-address-6283.spec.ts does. Desktop and phone run it;
 * every click is on the tile, which a phone has too.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready, goToAllPrinters } from '../fixtures'
import { fetchHosted } from '../module-cache'
import { allowDirectHttp, expectOnlyWho, lna, lanAsks } from '../fakes/lna'
import { CONSOLE } from '../fakes/console'
import { muon3dOutOfReach, ROUTE_PRINTER, useAllRoutes } from '../fakes/routes'
import { MOCK_PORT, VITE_PORT } from '../ports'
import { addressRoutes, expectBoxwoodFallback } from './address-fallback'
import { PRESETS, usePrinter } from './printer'

test.use({ serviceWorkers: 'block', signedIn: true })

// The hosted proxy can still be fulfilling asset requests when the last assertion
// finishes. Drain those handlers before Playwright disposes their fetch responses.
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'wait' })
})

const HOSTED = 'https://control.e2e.test'
const SECURE = 'abcdefghijklmnopqrst.muonlan.net'
const IP = '192.168.1.20'
const MOCK = `http://localhost:${MOCK_PORT}`

async function hostedPage (page: Page) {
  await page.route(`${HOSTED}/**`, async route => {
    const url = new URL(route.request().url())
    const response = await fetchHosted(route, `http://localhost:${VITE_PORT}${url.pathname}${url.search}`)
    if (url.pathname !== '/config.json') return route.fulfill({ response })
    const config = await response.json()
    config.blacklist = [...(config.blacklist ?? []), url.hostname, 'localhost', '127.0.0.1']
    config.endpoints = [MOCK]
    return route.fulfill({ response, json: config })
  })
}

async function nearby (page: Page, addrs: string[]) {
  await page.route(`${CONSOLE}/v1/links/nearby`, route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key' },
    body: JSON.stringify({
      printers: [{ printer_id: ROUTE_PRINTER.id, name: ROUTE_PRINTER.name, model: 'M1', linked: true, local_addrs: addrs, secure_name: SECURE }]
    })
  }))
}

/** This browser already holds another printer, so the one opened in place is not added to its saved list. */
async function otherSaved (page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('appInstances', JSON.stringify([{
      name: 'Walnut', apiUrl: 'http://muon-walnut-aaaa.local', socketUrl: 'ws://muon-walnut-aaaa.local/websocket', active: false, endpointId: 'ee'.repeat(32)
    }]))
  })
}

/** Set once the page has started: from then on the secure name answers only when the spec lets it. */
const armed = { on: false }

const item = (page: Page, name: string) => page.locator('.v-list-item').getByText(name, { exact: true })

/** Connect locally from the printer's menu: a picked route, held, so nothing else is tried behind it. */
async function connectLocally (page: Page) {
  await page.getByTestId('view-list').click()
  await page.getByRole('button', { name: `Options for ${ROUTE_PRINTER.name}`, exact: true }).first().click()
  await item(page, 'Connect locally').click()
}

/** Its page asks before anything without encryption (KAN-13413). `status`: the list reads the state of the other, saved printer. */
async function chooseAnyway (page: Page, status = false) {
  await expect(page.getByTestId('printer-opening-anyway')).toBeVisible({ timeout: 30_000 })
  await expectOnlyWho(page, { status })
  await page.getByTestId('printer-opening-anyway').click()
}

const tileOf = (page: Page) => page.locator('article[data-tid^="printer-tile-"]').filter({ hasText: ROUTE_PRINTER.name }).first()

async function expectOpeningThenReady (page: Page, release: () => void, native: boolean) {
  const tile = tileOf(page)
  armed.on = true
  await tile.getByRole('link', { name: `Open ${ROUTE_PRINTER.name}`, exact: true }).click()
  if (native) {
    release()
    return expectBoxwoodFallback(page, 'auto')
  }
  await chooseAnyway(page, true)
  // Muon3D lost it a moment ago, so the page may say that it reconnects.
  await expect(page.getByTestId('printer-opening')).toContainText(/(Opening .+|Reconnecting)…/)
  release()
  await expect(page.getByTestId('printer-opening')).toHaveCount(0, { timeout: 30_000 })
  await expect(page).toHaveURL(new RegExp(`^${HOSTED}/boxwood-367a`))
  await goToAllPrinters(page)
  await expect(page.getByRole('heading', { name: 'All printers', exact: true })).toBeVisible()
  // Ready, and never left on Connecting beside a connected printer.
  await expect(tileOf(page)).toContainText('Ready')
  await expect(tileOf(page)).not.toContainText('Connecting')
}

test.beforeEach(() => { armed.on = false })

test.describe('A local connect shows it is connecting, and the tile says Ready after', () => {
  test('by address: its page says it is opening while the printer is slow to answer, then the tile says Ready', async ({ page, account }) => {
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    const access = await addressRoutes(page, account)
    // Muon3D out of reach: the address is the last way in, never the first (KAN-12442).
    account.printers[0].online = false
    ;(account.printers[0] as unknown as { secure_name: string }).secure_name = SECURE
    await page.route(/^https:\/\/[a-z2-7]{20}\.muonlan\.net\/.*/, route => route.abort('namenotresolved'))
    await nearby(page, [IP])
    await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    await lna(page, access, IP)
    await page.route(`${MOCK}/server/muon/identity`, async route => {
      await gate
      await route.fulfill({
        json: { name: ROUTE_PRINTER.name, display: ROUTE_PRINTER.name, endpoint_id: ROUTE_PRINTER.id, derived_name: 'boxwood', suffix: '367a' },
        headers: { 'access-control-allow-origin': '*' }
      })
    })
    await otherSaved(page)
    await hostedPage(page)
    await muon3dOutOfReach(page)
    await page.goto(`${HOSTED}/`)
    await ready(page)
    if (access !== 'native') await allowDirectHttp(page)
    await expectOpeningThenReady(page, release, access === 'native')
  })

  test('by secure name: spinner while the probe is slow; when it fails, the page of the printer says why', async ({ page, account }) => {
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    await useAllRoutes(page, account)
    ;(account.printers[0] as unknown as { secure_name: string }).secure_name = SECURE
    await nearby(page, [])
    await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    await lna(page, 'granted', IP)
    await page.route(/^https:\/\/[a-z2-7]{20}\.muonlan\.net\/.*/, async route => {
      if (armed.on) await gate
      await route.abort('connectionrefused')
    })
    await otherSaved(page)
    await hostedPage(page)
    await page.goto(`${HOSTED}/`)
    await ready(page)
    const tile = page.locator('.tile').filter({ hasText: ROUTE_PRINTER.name }).first()
    armed.on = true
    await connectLocally(page)
    await expect(tile.getByTestId('tile-connecting')).toBeVisible()
    release()
    await expect(tile.getByTestId('tile-connecting')).toHaveCount(0)
    await expect(page.getByTestId('printer-opening-retry')).toBeVisible({ timeout: 30_000 })
    await expectOnlyWho(page, { status: true })
  })

  test('the service lists no nearby row, but a known 192.168.137.x address (a Windows hotspot): the secure name fails, its page asks, then it connects by address', async ({ page, account }) => {
    const KNOWN = '192.168.137.178'
    const access = await addressRoutes(page, account)
    ;(account.printers[0] as unknown as { secure_name: string }).secure_name = SECURE
    await page.route(/^https:\/\/[a-z2-7]{20}\.muonlan\.net\/.*/, route => route.abort('namenotresolved'))
    await page.route(`${CONSOLE}/v1/links/nearby`, route => route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key' },
      body: JSON.stringify({ printers: [] })
    }))
    await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    await lna(page, access, KNOWN)
    await page.route(`${MOCK}/server/muon/identity`, route => route.fulfill({
      json: { name: ROUTE_PRINTER.name, display: ROUTE_PRINTER.name, endpoint_id: ROUTE_PRINTER.id, derived_name: 'boxwood', suffix: '367a' },
      headers: { 'access-control-allow-origin': '*' }
    }))
    await page.addInitScript(([id, addr]) => {
      localStorage.setItem('muonKnownLanAddrs', JSON.stringify({ [id]: [addr] }))
    }, [ROUTE_PRINTER.id, KNOWN])
    await hostedPage(page)
    await page.goto(`${HOSTED}/`)
    await ready(page)
    if (access !== 'native') await allowDirectHttp(page)
    await connectLocally(page)
    if (access === 'native') return expectBoxwoodFallback(page, 'remembered')
    await chooseAnyway(page)
    await expect.poll(async () => (await lanAsks(page)).some(a => a.url.startsWith(`ws://${KNOWN}/websocket`))).toBe(true)
    await expect(page.getByTestId('route-problem-line')).toHaveCount(0)
  })
})

/**
 * KAN-12770: the hosted page searches this Wi-Fi for printers again. The service's list is empty; one printer answers
 * on the network. The page is served at an https origin, LAN addresses are answered by the fakes (e2e/fakes/lna.ts)
 * and every other private address is dead, so what the page asked of the network is recorded and nothing leaves the
 * browser. What the tab's lock does is checked against a real browser in wifi-search-lock-12770.spec.ts.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { CONSOLE, consoleState } from '../fakes/console'
import { lna, lanAsks, type LnaMode } from '../fakes/lna'
import { useAllRoutes } from '../fakes/routes'
import { MOCK_PORT, VITE_PORT } from '../ports'

test.use({ serviceWorkers: 'block', signedIn: false })

const HOSTED = 'https://control.e2e.test'
const IP = '192.168.1.20'
const ID = 'ab12'.repeat(16)
const NAME = 'Hazel · 41c2'
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }

async function hostedPage (page: Page) {
  await page.route(`${HOSTED}/**`, async route => {
    const url = new URL(route.request().url())
    const response = await route.fetch({ url: `http://localhost:${VITE_PORT}${url.pathname}${url.search}` })
    if (url.pathname !== '/config.json') return route.fulfill({ response })
    const config = await response.json()
    config.blacklist = [...(config.blacklist ?? []), url.hostname, 'localhost', '127.0.0.1']
    config.endpoints = []
    return route.fulfill({ response, json: config })
  })
}

/** `listed`: what the service lists beside this browser. `printer`: whether one answers at IP. */
async function start (page: Page, mode: LnaMode, { listed = [] as object[], printer = true } = {}) {
  // Every private address but the printer's is dead; the printer's is rewritten to the mock before it gets here.
  await page.route(/^http:\/\/(?:192\.168\.|10\.|172\.|muon3d\.local|muon-)/, route => route.abort())
  await useAllRoutes(page, consoleState())
  await page.route(`${CONSOLE}/v1/links/nearby`, route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key' },
    body: JSON.stringify({ printers: listed })
  }))
  await lna(page, mode, IP)
  await page.route(`http://localhost:${MOCK_PORT}/server/muon/identity`, route => printer
    ? route.fulfill({ headers: cors, json: { name: NAME, display: NAME, endpoint_id: ID, derived_name: 'hazel', suffix: '41c2' } })
    : route.abort())
  await page.route(`http://localhost:${MOCK_PORT}/server/muon/link`, route => route.fulfill({ headers: cors, json: { phase: 'unlinked' } }))
  if (mode === 'unsupported') await page.route(`http://${IP}/**`, route => route.abort())
  await hostedPage(page)
  await page.goto(`${HOSTED}/`)
  await ready(page)
}

const search = (page: Page) => page.getByTestId('wifi-search')
const button = (page: Page) => page.getByTestId('wifi-search-button')
const title = (page: Page) => page.getByTestId('wifi-search-title')
const found = (page: Page) => page.getByText(NAME).first()
const sockets = async (page: Page) => (await lanAsks(page)).filter(a => a.url.startsWith('ws'))

test('first visit: nothing is asked of the network before the click; one click finds the printer; the next visit finds it by itself', async ({ page }) => {
  await start(page, 'supported')
  await expect(button(page)).toBeVisible()
  await expect(search(page)).toContainText('Your browser will ask first, because this looks for devices on your network.')
  // Long enough for a search by itself to have begun, had there been one.
  await expect(page.getByTestId('nearby-empty')).toBeVisible()
  await page.waitForTimeout(3000)
  expect(await lanAsks(page)).toEqual([])
  // One search control, not two.
  await expect(page.getByRole('button', { name: /^Search (again|this)/ })).toHaveCount(1)

  await button(page).click()
  await expect(title(page)).toHaveText('Choose Allow in your browser.')
  await page.evaluate(() => (window as any).__lanGrant())
  await expect(found(page)).toBeVisible()
  await expect(title(page)).toHaveText('Found 1 printer on this Wi-Fi.', { timeout: 30_000 })
  const asks = await lanAsks(page)
  expect(asks.filter(a => a.space !== 'local')).toEqual([])
  expect(await sockets(page)).toEqual([])
  await expect(page.getByTestId('nearby-empty')).toHaveCount(0)

  // Read, not polled: what was found is not asked again and again over http.
  const count = (await lanAsks(page)).length
  await page.waitForTimeout(4000)
  expect((await lanAsks(page)).length).toBe(count)

  await page.reload()
  await ready(page)
  await expect(found(page)).toBeVisible({ timeout: 30_000 })
  expect(await sockets(page)).toEqual([])
})

test('the service already lists a printer: no search by itself, though access is allowed; the button is still there', async ({ page }) => {
  await start(page, 'granted', { listed: [{ printer_id: 'cd34'.repeat(16), name: 'Listed one', model: 'M1', linked: false, local_addrs: [] }] })
  await expect(page.getByText('Listed one').first()).toBeVisible()
  await page.waitForTimeout(3000)
  expect(await lanAsks(page)).toEqual([])
  await expect(button(page)).toBeVisible()
  await button(page).click()
  await expect(found(page)).toBeVisible({ timeout: 30_000 })
})

test('a found printer asks before it is opened without encryption', async ({ page }) => {
  await start(page, 'granted')
  await expect(found(page)).toBeVisible({ timeout: 30_000 })
  await page.getByRole('link', { name: `Open ${NAME}`, exact: true }).first().click()
  await expect(page.getByTestId('route-problem-line')).toContainText(`Couldn't make a secure connection to ${NAME}.`)
  expect(await sockets(page)).toEqual([])
  await page.getByTestId('route-choice-plain').click()
  await expect.poll(async () => (await sockets(page)).some(a => a.url.startsWith(`ws://${IP}/websocket`)), { timeout: 30_000 }).toBe(true)
})

test('nothing answers: the search ends in about 15 seconds and says so, with what to do next', async ({ page }) => {
  await start(page, 'granted', { printer: false })
  await button(page).click()
  await expect(title(page)).toHaveText('Searching this Wi-Fi…')
  await expect(title(page)).toHaveText('No printer answered on this Wi-Fi.', { timeout: 25_000 })
  await expect(page.getByTestId('wifi-search-detail')).toContainText('add it by the address on its screen')
  await expect(button(page)).toBeEnabled()
})

test('leaving the page stops the search', async ({ page }) => {
  await start(page, 'granted', { printer: false })
  // Dead addresses that never answer keep the search going.
  await page.unroute(/^http:\/\/(?:192\.168\.|10\.|172\.|muon3d\.local|muon-)/)
  await page.route(/^http:\/\/(?:192\.168\.|10\.|172\.|muon3d\.local|muon-)/, () => {})
  await button(page).click()
  await expect.poll(async () => (await lanAsks(page)).length).toBeGreaterThan(10)
  await page.evaluate(async () => {
    const { default: router } = await import(/* @vite-ignore */ ['', 'src', 'router', 'index.ts'].join('/'))
    await router.push('/library').then(() => {}, () => {})
  })
  await expect(search(page)).toHaveCount(0)
  await page.waitForTimeout(1500)
  const count = (await lanAsks(page)).length
  await page.waitForTimeout(3000)
  expect((await lanAsks(page)).length).toBe(count)
})

test('refused: it says how to allow it, asks nothing, and the other ways stay', async ({ page }) => {
  await start(page, 'denied')
  await button(page).click()
  await expect(title(page)).toHaveText('Your browser is blocking control.e2e.test from your network.')
  await expect(page.getByTestId('wifi-search-detail')).toContainText('set Local network access to Allow')
  expect(await lanAsks(page)).toEqual([])
  await expect(page.getByTestId('add-first-printer')).toBeVisible()
})

test('a browser that cannot search says so and what works instead, with no search button', async ({ page }) => {
  await start(page, 'unsupported')
  await expect(title(page)).toHaveText("This browser can't search your Wi-Fi.")
  await expect(page.getByTestId('wifi-search-detail')).toContainText('address from the printer')
  await expect(page.getByTestId('wifi-search-detail')).toContainText('Bluetooth')
  await expect(button(page)).toHaveCount(0)
  await expect(page.getByTestId('search-again')).toHaveCount(0)
  expect(await lanAsks(page)).toEqual([])
})

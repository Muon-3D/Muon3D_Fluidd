/**
 * KAN-9886: "Can't find your printer?" is a popup over the printers page. The link under the last card (and on the
 * first run) opens it, and it starts a search at once. It shows a status card and seven checks; nothing found offers
 * Search again, found lists the printers with Connect. Runs on desktop and on the phone project.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { CONSOLE } from '../fakes/console'
import { OPEN_PRINTER, useNearbyPrinters } from '../fakes/blePair'

test.use({ serviceWorkers: 'block', signedIn: true })

const FOUND_HOST = '192.168.77.9'
const CORS = { 'access-control-allow-origin': '*' }

/** The console's nearby list: empty until `state.found` is set, and slow enough to see the search. */
async function withNearby (page: Page, delayMs = 0) {
  const state = { found: false, asks: 0 }
  const requests: string[] = []
  await page.route(/^http:\/\/(?:192\.168\.|10\.)/, route => route.abort())
  await page.route(`${CONSOLE}/v1/links/nearby`, async route => {
    state.asks++
    if (delayMs) await new Promise(resolve => setTimeout(resolve, delayMs))
    const printers = state.found ? [{ printer_id: 'hazel-41c2', name: 'muon-hazel-41c2', model: 'M1', linked: false, local_addrs: [FOUND_HOST] }] : []
    return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify({ printers }) })
  })
  await page.route(`http://${FOUND_HOST}/**`, route => {
    const url = new URL(route.request().url())
    const headers = { ...CORS, 'access-control-allow-headers': '*' }
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    requests.push(`${route.request().method()} ${url.pathname}`)
    if (url.pathname === '/server/muon/identity') {
      return route.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify({ name: 'muon-hazel-41c2', display: 'muon-hazel-41c2', endpoint_id: 'hazel-41c2', derived_name: 'hazel', suffix: '41c2' }) })
    }
    return route.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify({ result: { status: { webhooks: { state: 'ready' }, print_stats: { state: 'standby' } } } }) })
  })
  return { state, requests }
}

const popup = (page: Page) => page.getByTestId('find-printer')

async function open (page: Page) {
  await page.goto('/')
  await ready(page)
  await page.getByTestId('find-printer-link').first().click()
  await expect(popup(page)).toBeVisible()
}

test('the link opens the popup, which searches at once: searching, then nothing, then found', async ({ page }) => {
  const nearby = await withNearby(page, 1200)
  await page.goto('/')
  await ready(page)
  await page.getByTestId('find-printer-link').first().click()

  await expect(popup(page)).toBeVisible()
  await expect(page.getByTestId('find-status')).toHaveAttribute('data-phase', 'searching')
  await expect(page.getByTestId('find-status-title')).toContainText('Searching')

  // Seven checks, in order, as one vertical list.
  const checks = page.getByTestId('find-checks').locator('li')
  await expect(checks).toHaveCount(7)
  await expect(checks.locator('b')).toHaveText([
    /on, at its home screen/, /Bluetooth on/, /Within about 10 m/, /same network/, /Try its address/, /Locked, or on someone/, /New or reset/
  ])

  await expect(page.getByTestId('find-status')).toHaveAttribute('data-phase', 'nothing', { timeout: 30_000 })
  await expect(page.getByTestId('find-status-title')).toContainText('Nothing found yet')
  const again = page.getByTestId('find-search-again')
  await expect(again).toBeVisible()

  nearby.state.found = true
  await again.click()
  await expect(page.getByTestId('find-status')).toHaveAttribute('data-phase', 'found', { timeout: 30_000 })
  await expect(page.getByTestId('find-found')).toContainText(/hazel/i)
  await expect(page.getByTestId('find-connect')).toBeVisible()
  await expect(page.getByTestId('find-search-again')).toHaveCount(0)
})

test('Connect opens the printer and closes the popup', async ({ page }) => {
  const nearby = await withNearby(page)
  nearby.state.found = true
  await open(page)
  await expect(page.getByTestId('find-connect')).toBeVisible({ timeout: 30_000 })
  // Opening a printer makes these requests; the background probes and status polls never do.
  const opened = () => nearby.requests.filter(r => /\/server\/(database\/item|aux\/openapi\.json|aux\/dev_mode)$/.test(r))
  expect(opened()).toHaveLength(0)
  await page.getByTestId('find-connect').click()
  await expect(popup(page)).toHaveCount(0)
  await expect.poll(() => opened().length, { timeout: 30_000 }).toBeGreaterThan(0)
})

test('Esc closes it, and Tab stays inside it', async ({ page }) => {
  await withNearby(page)
  await open(page)
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press('Tab')
    expect(await page.evaluate(() => !!document.activeElement?.closest('[data-tid="find-printer"]'))).toBe(true)
  }
  await page.keyboard.press('Shift+Tab')
  expect(await page.evaluate(() => !!document.activeElement?.closest('[data-tid="find-printer"]'))).toBe(true)
  await page.keyboard.press('Escape')
  await expect(popup(page)).toHaveCount(0)
  // Focus goes back to the link that opened it.
  await expect(page.getByTestId('find-printer-link').first()).toBeFocused()
  await open(page)
  await expect(popup(page)).toHaveAttribute('data-tid', 'find-printer')
  await expect(page.locator('[role="dialog"]')).toHaveCount(1)
  await expect(page.getByRole('dialog', { name: "Can't find your printer?" })).toBeVisible()
})

test('the address check takes an IP address, never a name', async ({ page }) => {
  await withNearby(page)
  await open(page)
  await page.getByTestId('find-address').fill('muon.local')
  await page.getByTestId('find-address-connect').click()
  await expect(page.getByTestId('find-address-problem')).toContainText('IP address')
  await page.getByTestId('find-address').fill('192.168.1.42')
  await page.getByTestId('find-address-connect').click()
  await expect(popup(page)).toHaveCount(0)
  await expect(page.getByTestId('add-printer-address')).toHaveValue('192.168.1.42')
})

test('Search over Bluetooth opens the browser chooser', async ({ page }) => {
  await useNearbyPrinters(page, OPEN_PRINTER)
  await page.addInitScript(() => {
    const bt = navigator.bluetooth as unknown as { requestDevice: (...a: unknown[]) => Promise<unknown> }
    const real = bt.requestDevice.bind(bt)
    ;(window as unknown as { __chooser: number }).__chooser = 0
    bt.requestDevice = (...a: unknown[]) => { (window as unknown as { __chooser: number }).__chooser++; return real(...a) }
  })
  await withNearby(page)
  await open(page)
  await expect(page.getByTestId('find-bluetooth')).toHaveText(/Search over Bluetooth/, { timeout: 30_000 })
  await page.getByTestId('find-bluetooth').click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { __chooser: number }).__chooser)).toBeGreaterThan(0)
})

test('without Web Bluetooth the button reads Get the Muon3D app', async ({ page }) => {
  await page.addInitScript(() => { Object.defineProperty(navigator, 'bluetooth', { value: undefined, configurable: true }) })
  await withNearby(page)
  await open(page)
  const button = page.getByTestId('find-bluetooth')
  await expect(button).toHaveText('Get the Muon3D app', { timeout: 30_000 })
  await expect(button).toHaveAttribute('href', /muon3d\.com\/app/)
})

test('on the first run the link is there too', async ({ page }) => {
  await withNearby(page)
  await page.route('**/config.json', async route => {
    const response = await route.fetch()
    const config = await response.json()
    config.blacklist = [...(config.blacklist ?? []), 'localhost', '127.0.0.1']
    config.endpoints = []
    await route.fulfill({ response, json: config })
  })
  await page.goto('/')
  await ready(page)
  await expect(page.getByTestId('printers-welcome')).toBeVisible()
  await page.getByTestId('find-printer-link').click()
  await expect(popup(page)).toBeVisible()
  await expect(page.getByTestId('find-checks').locator('li')).toHaveCount(7)
})

test('on a phone the popup fills one column with nothing sideways', async ({ page }) => {
  await withNearby(page)
  await open(page)
  const width = page.viewportSize()?.width ?? 1440
  const box = await popup(page).boundingBox()
  expect(box).not.toBeNull()
  if (width < 600) {
    expect(box!.width).toBeLessThanOrEqual(width)
    expect(await popup(page).evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  } else {
    expect(box!.width).toBeLessThanOrEqual(681)
  }
})

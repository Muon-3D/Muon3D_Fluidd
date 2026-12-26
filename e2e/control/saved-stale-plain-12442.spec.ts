/**
 * KAN-12442 (22 Dec): Ferret, saved in this browser at an address it no longer has, showed "Reading its status", then
 * "Not reachable", on control.muon3d.com, and a click did nothing, while the browser could reach it perfectly well.
 * KAN-9478 (saved-stale-address-9478.spec.ts) moves a stale address to the nearby SECURE name. Ferret holds no
 * certificate, so it has none, and the page never asked for it anywhere.
 *
 * - from the list it reads its state by itself and opens in place, and the saved entry follows it, once;
 * - another printer that has its old address is never opened as it;
 * - before the browser's local-network question is answered the card says so, never "Not reachable";
 * - its own page address asks for the click instead of saying "Opening" for ever.
 *
 * Desktop and phone both run it.
 */
import { readFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { test, expect, ready, goToAllPrinters } from '../fixtures'
import { cacheModules, isModule } from '../module-cache'
import { CONSOLE } from '../fakes/console'
import { expectOnlyWho, lna, type LnaMode } from '../fakes/lna'
import { useAllRoutes } from '../fakes/routes'
import { MOCK_PORT, VITE_PORT } from '../ports'

test.use({ serviceWorkers: 'block', signedIn: true })

const HOSTED = 'https://control.e2e.test'
const MOCK = `http://localhost:${MOCK_PORT}`
const FERRET = { id: 'fe44fe44'.repeat(8), name: 'Ferret · 80ED', ip: '192.168.137.177', mdns: 'muon-ferret-80ed.local' }
const STALE = '192.168.2.3'
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key' }

async function hostedPage (page: Page) {
  await cacheModules(page.context(), `http://localhost:${VITE_PORT}`, HOSTED)
  await page.route(`${HOSTED}/**`, async route => {
    const url = new URL(route.request().url())
    if (url.pathname !== '/config.json') {
      if (isModule(url.pathname + url.search)) return route.fallback()
      try {
        const response = await route.fetch({ url: `http://localhost:${VITE_PORT}${url.pathname}${url.search}`, maxRetries: 3 })
        return await route.fulfill({ response })
      } catch {
        return route.abort().catch(() => {})
      }
    }
    const config = JSON.parse(readFileSync(new URL('../../public/config.json', import.meta.url), 'utf8'))
    config.blacklist = [...(config.blacklist ?? []), 'localhost', '127.0.0.1']
    config.endpoints = [MOCK]
    return route.fulfill({ json: config })
  })
}

interface Scene { mode?: LnaMode, path?: string, ferretAt?: string | null, listed?: boolean, taken?: boolean, mdnsHost?: string }

async function start (page: Page, account: Parameters<typeof useAllRoutes>[1], { mode = 'granted', path = '/', ferretAt = FERRET.ip, listed = true, taken = false, mdnsHost }: Scene = {}) {
  // Chrome with local network access may ask a plain address from this page; Firefox blocks it as mixed content before
  // the stand-in hears it. So the other printer's answer is asked for over loopback (before lna(), which still records
  // the address itself).
  if (taken) {
    await page.addInitScript(([from, to]) => {
      const fetch = window.fetch.bind(window)
      window.fetch = (input, init) => typeof input === 'string' && input.startsWith(from) ? fetch(to + input.slice(from.length), init) : fetch(input, init)
    }, [`http://${STALE}/`, `${MOCK}/stale/`])
  }
  await lna(page, mode, ferretAt ?? '192.0.2.1')
  await useAllRoutes(page, account)
  // What nothing answers at. The printer itself is the mock, where lna() sends its address.
  await page.route(/^http:\/\/(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|[a-z0-9-]+\.local[/:])/i, route => route.abort('connectionrefused'))
  await page.route(`${MOCK}/server/muon/identity`, route => route.fulfill({
    json: { result: { name: 'Ferret', display: FERRET.name, endpoint_id: FERRET.id, derived_name: 'ferret', suffix: '80ed' } }, headers: cors
  }))
  if (taken) {
    await page.route(`${MOCK}/stale/server/muon/identity`, route => route.fulfill({
      json: { result: { name: 'Cutter', display: 'Cutter · 1A2B', endpoint_id: 'c0c0'.repeat(16), derived_name: 'cutter', suffix: '1a2b' } }, headers: cors
    }))
  }
  await page.route(`${CONSOLE}/v1/links/nearby`, route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: cors,
    body: JSON.stringify({ printers: listed ? [{ printer_id: FERRET.id, name: FERRET.name, model: 'M1', linked: false, access: 'open', local_addrs: [FERRET.ip] }] : [] })
  }))
  // The laptop's record, as it was: an old address, an EndpointId, no .local name.
  await page.addInitScript(([id, name, stale, mdnsHost]) => {
    if (localStorage.getItem('appInstances')) return
    localStorage.setItem('appInstances', JSON.stringify([{ name, apiUrl: `http://${stale}`, socketUrl: `ws://${stale}/websocket`, active: false, endpointId: id, ...(mdnsHost ? { mdnsHost } : {}) }]))
  }, [FERRET.id, FERRET.name, STALE, mdnsHost ?? ''])
  await hostedPage(page)
  await page.goto(`${HOSTED}${path}`)
  await ready(page)
}

const card = (page: Page) => page.locator('.tile, .hcard').filter({ hasText: 'Ferret' }).first()
const saved = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem('appInstances') ?? '[]') as Array<{ apiUrl: string, mdnsHost?: string }>).map(i => [i.apiUrl, i.mdnsHost]))

async function openAt (page: Page, host: string) {
  await expect.poll(() => page.evaluate(async () => {
    const { default: store } = await import(/* @vite-ignore */ ['', 'src', 'store', 'index.ts'].join('/'))
    const st = store.state as any
    return `${st.config.apiUrl}|${st.socket.open && st.socket.ready}`
  }), { timeout: 30_000 }).toBe(`http://${host}|true`)
}

test.describe('A saved printer with a stale address and no secure name (KAN-12442)', () => {
  test('from the list: its state is read by itself, a click opens it in place, and the entry follows it', async ({ page, account }) => {
    await start(page, account)
    await goToAllPrinters(page)
    await expect(card(page)).not.toContainText(/Reading its status|Not reachable/)
    await card(page).click()
    // Its page says why it is not secure, and asks (KAN-13413).
    await expect(page.getByTestId('printer-opening-anyway')).toBeVisible({ timeout: 30_000 })
    await expectOnlyWho(page, { status: true })
    await page.getByTestId('printer-opening-anyway').click()
    await openAt(page, FERRET.ip)
    await expect(page).toHaveURL(/\/ferret-80ed/)
    expect(await saved(page)).toEqual([[`http://${FERRET.ip}`, FERRET.mdns]])
    // Stopping it is as near as on any other route.
    await expect(page.getByRole('button', { name: /emergency stop/i }).first()).toBeVisible()
  })

  test('not on the service\'s list: found by its own .local name', async ({ page, account }) => {
    await start(page, account, { ferretAt: FERRET.mdns, listed: false })
    await goToAllPrinters(page)
    await card(page).click()
    await expect(page.getByTestId('printer-opening-anyway')).toBeVisible({ timeout: 30_000 })
    await expectOnlyWho(page, { status: true })
    await page.getByTestId('printer-opening-anyway').click()
    await openAt(page, FERRET.mdns)
    expect(await saved(page)).toEqual([[`http://${FERRET.mdns}`, FERRET.mdns]])
  })

  test('another printer has its old address and it is off: that one is never opened, and the page says where it looked', async ({ page, account }) => {
    await start(page, account, { ferretAt: null, listed: false, taken: true })
    await goToAllPrinters(page)
    // Off and not listed, it is a row in the Offline group: opened from its menu.
    await page.getByRole('button', { name: 'Options for Ferret' }).first().click()
    await page.locator('.v-list-item').getByText('Connect locally', { exact: true }).click()
    // On its own page, which cannot offer what does not answer.
    await expect(page.getByTestId('printer-opening-plain-said')).toContainText('Another printer has', { timeout: 30_000 })
    await expect(page.getByTestId('printer-opening-anyway')).toHaveCount(0)
    expect(await saved(page)).toEqual([[`http://${STALE}`, undefined]])
  })

  test('before the browser\'s question is answered the card says to open it, and opening it works', async ({ page, account }) => {
    await start(page, account, { mode: 'supported' })
    await goToAllPrinters(page)
    await expect(card(page)).toContainText('Open it to connect')
    await page.evaluate(() => (window as any).__lanGrant())
    await card(page).click()
    await expect(page.getByTestId('printer-opening-anyway')).toBeVisible({ timeout: 30_000 })
    await expectOnlyWho(page, { status: true })
    await page.getByTestId('printer-opening-anyway').click()
    await openAt(page, FERRET.ip)
  })

  test('access refused in the browser: that is what is said, with the printer\'s own page one tap away', async ({ page, account }) => {
    await start(page, account, { mode: 'denied' })
    await goToAllPrinters(page)
    await card(page).click()
    await expect(page.getByTestId('route-problem-line')).toContainText('keep control.e2e.test away from devices on your network')
    await expect(page.getByTestId('route-choice-open-page')).toBeVisible()
  })

  test('its own page address: asks for the click, then opens; a reload comes back to it', async ({ page, account }) => {
    await start(page, account, { path: '/ferret-80ed', mdnsHost: FERRET.mdns })
    await expect(page.getByTestId('printer-opening-anyway')).toBeVisible({ timeout: 30_000 })
    await expectOnlyWho(page, { status: true })
    await page.getByTestId('printer-opening-anyway').click()
    await openAt(page, FERRET.ip)
    await page.reload()
    // The page counts as loaded before the app has started (start.ts): asking its store sooner would load that first.
    await ready(page)
    await openAt(page, FERRET.ip)
  })
})

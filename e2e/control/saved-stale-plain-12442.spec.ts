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
import { cacheModules, fetchHosted, isModule } from '../module-cache'
import { CONSOLE } from '../fakes/console'
import { expectOnlyWho, lna, type LnaMode } from '../fakes/lna'
import { useAllRoutes } from '../fakes/routes'
import { addressRoutes, expectNoPlainChoice } from './address-fallback'
import { headerStop } from './stop-press'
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
        const response = await fetchHosted(route, `http://localhost:${VITE_PORT}${url.pathname}${url.search}`)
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
  const access = await addressRoutes(page, account, mode)
  await lna(page, access, ferretAt ?? '192.0.2.1')
  // What nothing answers at. The printer itself is the mock, where lna() sends its address.
  await page.route(/^http:\/\/(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|[a-z0-9-]+\.local[/:])/i, route => route.abort('connectionrefused'))
  await page.route(`${MOCK}/server/muon/identity`, route => route.fulfill({
    json: { result: { name: 'Ferret', display: FERRET.name, endpoint_id: FERRET.id, derived_name: 'ferret', suffix: '80ed' } }, headers: cors
  }))
  if (taken) {
    await page.route(`http://${STALE}/server/muon/identity`, route => route.fulfill({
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
  return access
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

async function expectSavedFallback (page: Page, listed: boolean, mdnsHost?: string) {
  await expect(page).toHaveURL(`${HOSTED}/ferret-80ed`)
  const opening = page.getByTestId('printer-opening')
  await expect(opening).toContainText(listed ? 'it has no certificate for a secure connection' : "Muon3D doesn't see Ferret", { timeout: 30_000 })
  await expect(opening).toContainText("This browser can't connect without one from control.e2e.test.")
  await expect(opening).toContainText('Link it to your Muon3D account, use the Muon3D app, or open this page in Chrome on a computer.')
  await expect(opening).not.toContainText(/another printer|Cutter|guest Wi-Fi|without encryption/i)
  await expect(page.getByTestId('printer-opening-link')).toBeVisible()
  await expect(page.getByTestId('printer-opening-retry')).toHaveText('Try again')
  await expect(page.getByTestId('muon-local-open')).toBeVisible()
  await expect(page.getByTestId('bluetooth-way-why')).toContainText("can't use Bluetooth")
  await expect(headerStop(page)).toBeVisible()
  await expect(headerStop(page)).toHaveAccessibleName('Emergency stop Ferret')
  await expect(headerStop(page)).toBeEnabled()
  expect(await saved(page)).toEqual([[`http://${STALE}`, mdnsHost]])
  await expectNoPlainChoice(page)
}

test.describe('A saved printer with a stale address and no secure name (KAN-12442)', () => {
  test('from the list: its state is read by itself, a click opens it in place, and the entry follows it', async ({ page, account }) => {
    const access = await start(page, account)
    await goToAllPrinters(page)
    await expect(card(page)).not.toContainText(/Reading its status|Not reachable/)
    await card(page).click()
    if (access === 'native') return expectSavedFallback(page, true)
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
    const access = await start(page, account, { ferretAt: FERRET.mdns, listed: false })
    await goToAllPrinters(page)
    await card(page).click()
    if (access === 'native') return expectSavedFallback(page, false)
    await expect(page.getByTestId('printer-opening-anyway')).toBeVisible({ timeout: 30_000 })
    await expectOnlyWho(page, { status: true })
    await page.getByTestId('printer-opening-anyway').click()
    await openAt(page, FERRET.mdns)
    expect(await saved(page)).toEqual([[`http://${FERRET.mdns}`, FERRET.mdns]])
  })

  test('another printer has its old address and it is off: that one is never opened, and the page says where it looked', async ({ page, account }) => {
    const access = await start(page, account, { ferretAt: null, listed: false, taken: true })
    await goToAllPrinters(page)
    if (access === 'native') {
      // No secure name and no way to ask the old address. The card itself still opens.
      await page.getByTestId('view-list').click()
      // The card is also a button. Its name includes the name of the menu button.
      await page.getByRole('button', { name: 'Options for Ferret', exact: true }).click()
      const menu = page.locator('.menuable__content__active:visible')
      const local = menu.locator('[data-action="connect-local"]')
      await expect(local).toHaveClass(/v-list-item--disabled/)
      const hint = local.locator('.v-list-item__subtitle')
      await expect(hint).toHaveText('Link it to your Muon3D account, use the Muon3D app, or open this page in Chrome on a computer.')
      expect(await hint.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'the hint is read whole').toBe(true)
      await expect(menu.locator('[data-action="connect-cloud"]')).toHaveCount(0)
      await expect(menu.locator('[data-action="connect-bluetooth"]')).toHaveClass(/v-list-item--disabled/)
      await page.keyboard.press('Escape')
      await page.getByTestId('view-grid').click()
      await card(page).click()
      return expectSavedFallback(page, false)
    }
    // Off and not listed, it is a row in the Offline group: opened from its menu.
    await page.getByRole('button', { name: 'Options for Ferret' }).first().click()
    await page.locator('.v-list-item').getByText('Connect locally', { exact: true }).click()
    // On its own page, which cannot offer what does not answer.
    await expect(page.getByTestId('printer-opening-plain-said')).toContainText('Another printer has', { timeout: 30_000 })
    await expect(page.getByTestId('printer-opening-anyway')).toHaveCount(0)
    expect(await saved(page)).toEqual([[`http://${STALE}`, undefined]])
  })

  test('before the browser\'s question is answered the card says to open it, and opening it works', async ({ page, account }) => {
    const access = await start(page, account, { mode: 'supported' })
    await goToAllPrinters(page)
    if (access === 'native') {
      await expect(card(page).getByTestId('card-state-pill')).toHaveText("This browser can't check")
      await expect(card(page)).not.toContainText(/Permission needed|Open it to connect/)
      await card(page).click()
      return expectSavedFallback(page, true)
    }
    await expect(card(page)).toContainText('Open it to connect')
    await page.evaluate(() => (window as any).__lanGrant())
    await card(page).click()
    await expect(page.getByTestId('printer-opening-anyway')).toBeVisible({ timeout: 30_000 })
    await expectOnlyWho(page, { status: true })
    await page.getByTestId('printer-opening-anyway').click()
    await openAt(page, FERRET.ip)
  })

  test('access refused in the browser: that is what is said, with another try one tap away', async ({ page, account }) => {
    const access = await start(page, account, { mode: 'denied' })
    await goToAllPrinters(page)
    await card(page).click()
    if (access === 'native') return expectSavedFallback(page, true)
    await expect(page.getByTestId('route-problem-line')).toContainText('keep control.e2e.test away from devices on your network')
    await expect(page.getByTestId('route-choice-retry')).toBeVisible()
  })

  test('its own page address: asks for the click, then opens; a reload comes back to it', async ({ page, account }) => {
    const access = await start(page, account, { path: '/ferret-80ed', mdnsHost: FERRET.mdns })
    if (access === 'native') {
      await expectSavedFallback(page, true, FERRET.mdns)
      await page.reload()
      await ready(page)
      return expectSavedFallback(page, true, FERRET.mdns)
    }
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

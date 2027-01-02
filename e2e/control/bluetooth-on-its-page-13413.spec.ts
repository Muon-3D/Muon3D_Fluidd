/**
 * KAN-13413: Jack, 24 Dec 2026, on a network with no secure way to his printer: the page offered to go on without
 * encryption, and nothing else. The secure way that needs no network stands first now, and one press opens the browser's
 * own list. The page is the hosted one; the radio and the wasm client are faked at their edges (e2e/fakes/blePair.ts).
 *
 * `SHOTS=<folder>` also keeps pictures of the page, `THEME=light` in the light one.
 */
import { readFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import NodeSocket from 'ws'
import { test, expect, ready } from '../fixtures'
import { cacheModules, fetchHosted, isModule } from '../module-cache'
import { MAPLE, PAIRED_BEFORE, useNearbyPrinters } from '../fakes/blePair'
import { CONSOLE } from '../fakes/console'
import { lna } from '../fakes/lna'
import { MOCK_PORT, VITE_PORT } from '../ports'
import { useAppearance } from '../theme'
import { addressMode, expectNoPlainChoice } from './address-fallback'
import { headerStop, stopOnTop } from './stop-press'

test.use({ signedIn: false, serviceWorkers: 'block' })

const HOSTED = 'https://control.e2e.test'
const IP = '192.168.137.177'
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key' }
const asks = (page: Page) => page.evaluate(() => ((window as any).__bluetoothAsks ?? []).length as number)

/** Maple, on this network with no secure way in, on its own page. `picked`: what the person chooses in the browser's list. */
async function onItsPage (page: Page, picked = MAPLE, { bluetooth = true, here = true } = {}) {
  await useAppearance(page, process.env.THEME === 'light' ? 'light' : 'dark')
  const access = await addressMode(page)
  await lna(page, access, IP)
  if (access !== 'native') await useNearbyPrinters(page, picked, { advertise: false })
  await cacheModules(page.context(), `http://localhost:${VITE_PORT}`, HOSTED)
  await page.route(`${HOSTED}/**`, async route => {
    const url = new URL(route.request().url())
    if (/muon_link_web\.js$/.test(url.pathname)) return route.fallback()
    if (url.pathname !== '/config.json') {
      if (isModule(url.pathname + url.search)) return route.fallback()
      const response = await fetchHosted(route, `http://localhost:${VITE_PORT}${url.pathname}${url.search}`).catch(() => null)
      return response ? route.fulfill({ response }) : route.abort().catch(() => {})
    }
    const config = JSON.parse(readFileSync(new URL('../../public/config.json', import.meta.url), 'utf8'))
    config.blacklist = [...(config.blacklist ?? []), 'control.e2e.test', 'localhost', '127.0.0.1']
    config.endpoints = []
    return route.fulfill({ json: config })
  })
  await page.route(/^https:\/\/[a-z2-7]{20}\.muonlan\.net\/.*/, route => route.abort('namenotresolved'))
  // Behind another router: the service lists it, and nothing answers at its address.
  if (!here) await page.route(`http://localhost:${MOCK_PORT}/**`, route => route.abort('timedout'))
  else {
    await page.route(`http://localhost:${MOCK_PORT}/server/muon/identity`, route => route.fulfill({
      json: { result: { name: 'Maple', display: 'Maple · E5CA', endpoint_id: MAPLE.id, derived_name: 'maple', suffix: 'e5ca' } }, headers: cors
    }))
  }
  await page.route(`${CONSOLE}/v1/links/nearby`, route => route.fulfill({
    json: { printers: [{ printer_id: MAPLE.id, name: 'Maple · E5CA', model: 'M1', linked: false, access: 'open', local_addrs: [IP] }] }, headers: cors
  }))
  if (access !== 'native') {
    await bridgeRadio(page)
    if (!bluetooth) await page.addInitScript(() => { Object.defineProperty(navigator, 'bluetooth', { configurable: true, value: undefined }) })
  }
  await page.goto(`${HOSTED}/maple-e5ca`)
  await ready(page)
  if (access === 'native') {
    await expectMapleFallback(page)
  } else {
    await expect(page.getByTestId('printer-opening-insecure')).toBeVisible({ timeout: 30_000 })
  }
  return access
}

async function bridgeRadio (page: Page) {
  // The printer's live connection behind the radio, bridged from here: a secure page may not open one to the mock itself.
  await page.routeWebSocket(new RegExp(`^ws://localhost:${MOCK_PORT}/`), ws => {
    const server = new NodeSocket(ws.url())
    const waiting: Array<string | Buffer> = []
    server.on('open', () => { for (const m of waiting.splice(0)) server.send(m) })
    server.on('message', (data, binary) => ws.send(binary ? (data as Buffer) : data.toString()))
    server.on('close', () => { ws.close().catch(() => {}) })
    server.on('error', () => { ws.close().catch(() => {}) })
    ws.onMessage(message => { if (server.readyState === NodeSocket.OPEN) server.send(message); else waiting.push(message) })
    ws.onClose(() => server.close())
  })
}

/** Neither the radio nor the address can be tried here, even when a printer would have answered. */
async function expectMapleFallback (page: Page) {
  const opening = page.getByTestId('printer-opening')
  await expect(opening.getByRole('heading')).toHaveText("This browser can't check", { timeout: 30_000 })
  await expect(page.getByTestId('listing-help')).toContainText('Connect this device to the same Wi-Fi as the printer.')
  await expect(page.getByTestId('bluetooth-way-why')).toContainText("This browser can't use Bluetooth. Use Chrome")
  await expect(page.getByTestId('printer-opening-link')).toHaveText('Link to your account')
  await expect(page.getByTestId('printer-opening-retry')).toHaveText('Try again')
  await expect(page.getByTestId('muon-local-open')).toBeVisible()
  await expect(page.getByTestId('stop-no-way')).toContainText("This browser can't reach Maple.")
  await expect(headerStop(page)).toBeEnabled()
  await expect(page.getByTestId('printer-opening-stop-goes')).toHaveCount(0)
  await expect(page.getByTestId('printer-opening-risk')).toHaveCount(0)
  await expect(page).toHaveURL(`${HOSTED}/maple-e5ca`)
  await expectNoPlainChoice(page)
}

/** The printer's own state is on the page, over Bluetooth: more than that the waiting page has gone. */
async function shown (page: Page) {
  await expect.poll(() => page.evaluate(async () => {
    const { default: store } = await import(/* @vite-ignore */ ['', 'src', 'store', 'index.ts'].join('/'))
    const s = store.state as any
    return `${s.socket.open} ${!!s.printer.printer.print_stats?.state} ${(window as any).__e2ePair.linkUp()}`
  }), { timeout: 30_000 }).toBe('true true true')
  await expect(page.getByTestId('printer-opening')).toHaveCount(0)
}

async function picture (page: Page, name: string) {
  if (!process.env.SHOTS) return
  await page.waitForTimeout(600)
  await page.screenshot({ path: `${process.env.SHOTS}/${name}-${test.info().project.name}-${process.env.THEME ?? 'dark'}.png` })
}

test('KAN-13413: Bluetooth stands first, the unencrypted way last, and one press opens the printer', async ({ page }) => {
  if (await onItsPage(page) === 'native') {
    const first = page.getByTestId('printer-opening').getByRole('button').first()
    await expect(first).toHaveText('Link to your account')
    await expect(first).toBeEnabled()
    return
  }
  await expect(page.getByTestId('printer-opening-anyway')).toBeVisible({ timeout: 30_000 })
  const buttons = page.getByTestId('printer-opening').locator('button, a')
  await expect(buttons.nth(1)).toHaveText(/Connect over Bluetooth/)
  await expect(buttons.nth(2)).toHaveText(/Try again/)
  await expect(buttons.last()).toHaveAttribute('data-tid', 'printer-opening-anyway')
  await picture(page, 'bluetooth-first')
  const before = await asks(page)
  await page.getByTestId('bluetooth-way-connect').click()
  await shown(page)
  await expect(page).toHaveURL(/\/maple-e5ca(\/|$)/)
  expect(await asks(page) - before).toBe(1)
})

test('KAN-13413: all of it fits a small phone, and the emergency stop and what the press risks stay in sight with "Why?" open', async ({ page, browserName }) => {
  if (test.info().project.name === 'phone' || browserName !== 'chromium') await page.setViewportSize({ width: 375, height: 667 })
  if (await onItsPage(page) === 'native') {
    const stop = headerStop(page)
    await expect(stop).toBeInViewport({ ratio: 1 })
    const before = await stop.boundingBox()
    await expect(page.getByTestId('printer-opening-why')).toHaveCount(0)
    await page.getByTestId('muon-local-cancel').click()
    await expect(page.getByTestId('muon-local-question')).toHaveCount(0)
    expect(await stop.boundingBox()).toEqual(before)
    expect(await stopOnTop(page)).toBe(true)
    return
  }
  await expect(page.getByTestId('printer-opening-anyway')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('printer-opening-stop-goes')).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId('printer-opening-stop-goes')).toBeInViewport({ ratio: 1 })
  await expect(page.getByTestId('printer-opening-risk')).toBeInViewport({ ratio: 1 })
  await picture(page, 'small-phone')
  const stop = page.getByRole('button', { name: /emergency stop/i }).first()
  const place = await stop.boundingBox()
  await page.getByTestId('printer-opening-why').click()
  await expect(page.getByTestId('printer-opening-reason')).toContainText('It has no certificate for a secure connection.')
  await expect(page.getByTestId('printer-opening-risk')).toBeVisible()
  await picture(page, 'why-open')
  await page.getByTestId('printer-opening-risk').scrollIntoViewIfNeeded()
  expect(await stop.boundingBox()).toEqual(place)
  // Nothing lies over it: a press there meets the stop itself.
  expect(await stop.evaluate(el => {
    const b = el.getBoundingClientRect()
    return el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2))
  })).toBe(true)
})

test('KAN-13413: a browser without Bluetooth offers the next best way first, and one line says what to use', async ({ page }) => {
  if (await onItsPage(page, MAPLE, { bluetooth: false }) === 'native') {
    await expect(page.getByTestId('bluetooth-way-why')).toHaveCount(1)
    await expect(page.getByTestId('printer-opening-link')).toBeVisible()
    return
  }
  await expect(page.getByTestId('printer-opening-anyway')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('bluetooth-way-connect')).toHaveCount(0)
  await expect(page.getByTestId('bluetooth-way-why')).toContainText('Use Chrome')
  await expect(page.getByTestId('printer-opening').locator('.cbtn--primary')).toHaveText('Link to your account')
  await picture(page, 'without-bluetooth')
})

test('KAN-13413: a printer that can\'t be reached here is said to be that, with Bluetooth and no "Connect anyway"', async ({ page }) => {
  if (await onItsPage(page, MAPLE, { here: false }) === 'native') {
    await expect(page.getByTestId('listing-help')).toContainText('It may be connected to a hotspot')
    await expect(page.getByTestId('printer-opening')).not.toContainText("Maple can't be reached from here.")
    return
  }
  // KAN-14831, 29 Dec 2026: a printer the service lists behind the same internet connection is not said to be on this network.
  // It "can't be reached from here", and only once this browser has tried.
  await expect(page.getByTestId('printer-opening-insecure')).toHaveText("Maple can't be reached from here.", { timeout: 40_000 })
  await expect(page.getByTestId('bluetooth-way-connect')).toBeVisible()
  await expect(page.getByTestId('printer-opening-anyway')).toHaveCount(0)
  await expect(page.getByTestId('printer-opening-risk')).toHaveCount(0)
  await picture(page, 'not-reachable')
})

test('KAN-13413: another printer chosen in the list is named and not opened', async ({ page }) => {
  if (await onItsPage(page, PAIRED_BEFORE) === 'native') {
    await expect(page.getByTestId('printer-opening')).not.toContainText('Boxwood')
    await expect(page.getByTestId('bluetooth-way-said')).toHaveCount(0)
    return
  }
  await page.getByTestId('bluetooth-way-connect').click()
  await expect(page.getByTestId('bluetooth-way-said')).toContainText('Boxwood', { timeout: 20_000 })
  await expect(page.getByTestId('bluetooth-way-said')).toContainText('Maple')
  await picture(page, 'another-printer-chosen')
  await expect(page.getByTestId('printer-opening')).toBeVisible()
  await expect(page).toHaveURL(/\/maple-e5ca(\/|$)/)
})

test('KAN-13413: after a reload the page says what to do, "Try again" opens the list, and nothing claims to be connected', async ({ page }) => {
  if (await onItsPage(page) === 'native') {
    await page.reload()
    await ready(page)
    await expectMapleFallback(page)
    await expect(page.locator('body')).not.toContainText(/Connected locally|Connecting…|choose Maple/)
    await page.getByTestId('muon-local-cancel').click()
    await page.getByTestId('printer-opening-retry').click()
    await expectMapleFallback(page)
    return
  }
  await page.getByTestId('bluetooth-way-connect').click()
  await shown(page)
  await page.evaluate(() => sessionStorage.setItem('e2eForgets', '1'))
  await page.reload()
  await ready(page)
  await expect(page.getByTestId('printer-opening')).toContainText('Press "Try again" and choose Maple', { timeout: 30_000 })
  await expect(page.locator('body')).not.toContainText('Connected locally')
  // The corner that names the connection, with its menu, is not there while the page's printer is not open (KAN-13817).
  if (test.info().project.name === 'desktop') await expect(page.locator('.app-rail__route-name')).toHaveCount(0)
  // Nor that anything is under way, and by its name.
  await expect(page.locator('body')).not.toContainText('Connecting…')
  await picture(page, 'after-a-reload')
  await page.getByTestId('bluetooth-way-connect').click()
  await shown(page)
})

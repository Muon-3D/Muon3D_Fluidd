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
import { cacheModules, isModule } from '../module-cache'
import { MAPLE, PAIRED_BEFORE, useNearbyPrinters } from '../fakes/blePair'
import { CONSOLE } from '../fakes/console'
import { lna } from '../fakes/lna'
import { MOCK_PORT, VITE_PORT } from '../ports'
import { useAppearance } from '../theme'

test.use({ signedIn: false, serviceWorkers: 'block' })

const HOSTED = 'https://control.e2e.test'
const IP = '192.168.137.177'
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key' }
const asks = (page: Page) => page.evaluate(() => ((window as any).__bluetoothAsks ?? []).length as number)

/** Maple, on this network with no secure way in, on its own page. `picked`: what the person chooses in the browser's list. */
async function onItsPage (page: Page, picked = MAPLE) {
  await useAppearance(page, process.env.THEME === 'light' ? 'light' : 'dark')
  await lna(page, 'granted', IP)
  await useNearbyPrinters(page, picked, { advertise: false })
  await cacheModules(page.context(), `http://localhost:${VITE_PORT}`, HOSTED)
  await page.route(`${HOSTED}/**`, async route => {
    const url = new URL(route.request().url())
    if (/muon_link_web\.js$/.test(url.pathname)) return route.fallback()
    if (url.pathname !== '/config.json') {
      if (isModule(url.pathname + url.search)) return route.fallback()
      const response = await route.fetch({ url: `http://localhost:${VITE_PORT}${url.pathname}${url.search}`, maxRetries: 3 }).catch(() => null)
      return response ? route.fulfill({ response }) : route.abort().catch(() => {})
    }
    const config = JSON.parse(readFileSync(new URL('../../public/config.json', import.meta.url), 'utf8'))
    config.blacklist = [...(config.blacklist ?? []), 'control.e2e.test', 'localhost', '127.0.0.1']
    config.endpoints = []
    return route.fulfill({ json: config })
  })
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
  await page.route(/^https:\/\/[a-z2-7]{20}\.muonlan\.net\/.*/, route => route.abort('namenotresolved'))
  await page.route(`http://localhost:${MOCK_PORT}/server/muon/identity`, route => route.fulfill({
    json: { result: { name: 'Maple', display: 'Maple · E5CA', endpoint_id: MAPLE.id, derived_name: 'maple', suffix: 'e5ca' } }, headers: cors
  }))
  await page.route(`${CONSOLE}/v1/links/nearby`, route => route.fulfill({
    json: { printers: [{ printer_id: MAPLE.id, name: 'Maple · E5CA', model: 'M1', linked: false, access: 'open', local_addrs: [IP] }] }, headers: cors
  }))
  await page.goto(`${HOSTED}/maple-e5ca`)
  await ready(page)
  await expect(page.getByTestId('printer-opening-insecure')).toBeVisible({ timeout: 30_000 })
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
  await onItsPage(page)
  await expect(page.getByTestId('printer-opening-anyway')).toBeVisible({ timeout: 30_000 })
  const buttons = page.locator('.printer-opening__actions').locator('button, a')
  await expect(buttons.first()).toHaveText(/Connect over Bluetooth/)
  await expect(buttons.nth(1)).toHaveText(/Try again/)
  await expect(buttons.last()).toHaveAttribute('data-tid', 'printer-opening-anyway')
  await picture(page, 'bluetooth-first')
  const before = await asks(page)
  await page.getByTestId('bluetooth-way-connect').click()
  await shown(page)
  await expect(page).toHaveURL(/\/maple-e5ca(\/|$)/)
  expect(await asks(page) - before).toBe(1)
})

test('KAN-13413: another printer chosen in the list is named and not opened', async ({ page }) => {
  await onItsPage(page, PAIRED_BEFORE)
  await page.getByTestId('bluetooth-way-connect').click()
  await expect(page.getByTestId('bluetooth-way-said')).toContainText('Boxwood', { timeout: 20_000 })
  await expect(page.getByTestId('bluetooth-way-said')).toContainText('Maple')
  await picture(page, 'another-printer-chosen')
  await expect(page.getByTestId('printer-opening')).toBeVisible()
  await expect(page).toHaveURL(/\/maple-e5ca(\/|$)/)
})

test('KAN-13413: after a reload the page says what to do, "Try again" opens the list, and nothing claims to be connected', async ({ page }) => {
  await onItsPage(page)
  await page.getByTestId('bluetooth-way-connect').click()
  await shown(page)
  await page.evaluate(() => sessionStorage.setItem('e2eForgets', '1'))
  await page.reload()
  await ready(page)
  await expect(page.getByTestId('printer-opening')).toContainText('Press "Try again" and choose Maple', { timeout: 30_000 })
  await expect(page.locator('body')).not.toContainText('Connected locally')
  if (test.info().project.name === 'desktop') {
    const icon = page.getByTestId('route-icon')
    await expect(page.locator('.app-rail__route-name')).toHaveText('Not connected')
    await expect(icon).toHaveClass(/app-rail__route-icon--dim/)
  }
  // Nor that anything is under way, and by its name.
  await expect(page.locator('body')).not.toContainText('Connecting…')
  await picture(page, 'after-a-reload')
  await page.getByTestId('bluetooth-way-connect').click()
  await shown(page)
})

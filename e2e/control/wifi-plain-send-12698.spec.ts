/**
 * KAN-12698: changing the Wi-Fi from Control on a connection that is not encrypted asks "are you sure?" instead of
 * refusing. The https page reaches the printer at a plain LAN address the way connect-direct-address-6283 does
 * (e2e/fakes/lna.ts): what the page sends there is answered by the mock printer.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { CONSOLE } from '../fakes/console'
import { ROUTE_PRINTER, useAllRoutes } from '../fakes/routes'
import { allowDirectHttp, expectOnlyWho, lna } from '../fakes/lna'
import { MOCK_PORT, VITE_PORT } from '../ports'
import { PRESETS, usePrinter } from './printer'

test.use({ serviceWorkers: 'block', signedIn: true })

const HOSTED = 'https://control.e2e.test'
const IP = '192.168.1.20'
const PASSWORD = 'example-passphrase'
const CONNECT = '**/server/aux/wifi/connect'

/** Nothing saved, so joining asks for a password; every join that reaches the printer is kept. */
async function network (page: Page) {
  const joins: Array<{ body: unknown, headers: Record<string, string> }> = []
  await page.route('**/server/aux/wifi/saved**', route => route.fulfill({ json: [], headers: { 'access-control-allow-origin': '*' } }))
  await page.route(CONNECT, route => {
    const request = route.request()
    if (request.method() !== 'POST') return route.fallback()
    joins.push({ body: request.postDataJSON(), headers: request.headers() })
    return route.fulfill({ json: { status: 'connecting' }, headers: { 'access-control-allow-origin': '*' } })
  })
  return joins
}

async function askToJoin (page: Page) {
  await page.getByTestId('wifi-networks').locator('[data-ssid="Office"]').getByRole('button', { name: 'Connect' }).click()
  await page.getByTestId('wifi-proceed').click()
  await page.getByTestId('wifi-password').fill(PASSWORD)
  await page.getByTestId('wifi-connect').click()
}

/** The hosted page, connected in place to the printer's plain LAN address: its secure name never resolves. */
async function connectByAddress (page: Page, account: Parameters<typeof useAllRoutes>[1]) {
  await useAllRoutes(page, account)
  await page.route(/^https:\/\/[a-z2-7]{20}\.muonlan\.net\/.*/, route => route.abort('namenotresolved'))
  await page.route(`${CONSOLE}/v1/links/nearby`, route => route.fulfill({
    contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key' },
    body: JSON.stringify({ printers: [{ printer_id: ROUTE_PRINTER.id, name: ROUTE_PRINTER.name, model: 'M1', linked: true, local_addrs: [IP] }] })
  }))
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await lna(page, 'granted', IP)
  await page.route(`http://localhost:${MOCK_PORT}/server/muon/identity`, route => route.fulfill({
    json: { name: ROUTE_PRINTER.name, display: ROUTE_PRINTER.name, endpoint_id: ROUTE_PRINTER.id, suffix: '367a' },
    headers: { 'access-control-allow-origin': '*' }
  }))
  await page.route(`${HOSTED}/**`, async route => {
    const url = new URL(route.request().url())
    const response = await route.fetch({ url: `http://localhost:${VITE_PORT}${url.pathname}${url.search}` })
    if (url.pathname !== '/config.json') return route.fulfill({ response })
    const config = await response.json()
    config.blacklist = [...(config.blacklist ?? []), url.hostname, 'localhost', '127.0.0.1']
    config.endpoints = [`http://localhost:${MOCK_PORT}`]
    return route.fulfill({ response, json: config })
  })
  await page.goto(`${HOSTED}/`)
  await ready(page)
  await allowDirectHttp(page)
  await page.getByTestId('view-list').click()
  await page.getByRole('button', { name: `Options for ${ROUTE_PRINTER.name}`, exact: true }).first().click()
  await page.locator('.v-list-item').getByText('Connect locally', { exact: true }).click()
  // Its page asks first (KAN-13413).
  await expect(page.getByTestId('printer-opening-anyway')).toBeVisible({ timeout: 30_000 })
  await expectOnlyWho(page)
  await page.getByTestId('printer-opening-anyway').click()
  await expect(page.getByTestId('printer-opening')).toHaveCount(0, { timeout: 30_000 })
  await expect(page).toHaveURL(new RegExp(`^${HOSTED}/boxwood-367a`), { timeout: 30_000 })
}

test('at a plain address: Cancel sends nothing, Send anyway sends once', async ({ page, account }) => {
  test.setTimeout(150_000)
  await connectByAddress(page, account)
  const joins = await network(page)
  await page.evaluate(async () => {
    const { default: router } = await import(/* @vite-ignore */ ['', 'src', 'router', 'index.ts'].join('/'))
    await router.push('/boxwood-367a/wifi')
  })

  await expect(page.getByTestId('wifi-box')).toBeVisible()
  await askToJoin(page)
  const dialog = page.getByRole('dialog').filter({ hasText: 'without encryption' })
  await expect(dialog.getByRole('heading', { name: 'Send the Wi-Fi password without encryption?' })).toBeVisible()
  await expect(dialog.getByTestId('plain-send-text')).toContainText("isn't encrypted. Someone on this network could read the Wi-Fi password.")
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(page.getByTestId('plain-send-text')).toHaveCount(0)
  expect(joins).toEqual([])

  await askToJoin(page)
  await page.getByRole('button', { name: 'Send anyway' }).click()
  await expect.poll(() => joins.length).toBe(1)
  expect(joins[0].body).toEqual({ ssid: 'Office', password: PASSWORD })
  expect(joins[0].headers.authorization).toBeUndefined()
  await expect(page.getByTestId('plain-send-text')).toHaveCount(0)
  expect(joins).toHaveLength(1)
})

test('on a secure connection there is no question', async ({ page, open }) => {
  await usePrinter(page)
  const joins = await network(page)
  await open('/wifi')
  await askToJoin(page)
  await expect.poll(() => joins.length).toBe(1)
  await expect(page.getByTestId('plain-send-text')).toHaveCount(0)
})

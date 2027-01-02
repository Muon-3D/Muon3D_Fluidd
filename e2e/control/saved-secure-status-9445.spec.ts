/**
 * KAN-9445: on the https page, saved printers that connected over their secure name (https://<id>.muonlan.net) were
 * never status-read, so with the service putting them beside this browser their tiles spun on "Connecting" for ever.
 * Each now gets a light status read when the list opens (and every 15 s after), and shows what it is doing.
 *
 * Three saved secure-name printers, none open: within 15 s every tile shows its real state, none stays on Connecting.
 * Desktop and phone run it.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { fetchHosted } from '../module-cache'
import { CONSOLE } from '../fakes/console'
import { expectNoPlainRequests, lna } from '../fakes/lna'
import { addressMode } from './address-fallback'
import { VITE_PORT } from '../ports'

test.use({ serviceWorkers: 'block', signedIn: true })

const HOSTED = 'https://control.e2e.test'
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key', 'access-control-allow-methods': '*' }

const PRINTERS = [
  { name: 'Newt', secure: 'aaaaaaaaaaaaaaaaaaaa', id: 'a1'.repeat(32), job: 'standby' },
  { name: 'Bradawl', secure: 'bbbbbbbbbbbbbbbbbbbb', id: 'b2'.repeat(32), job: 'paused' },
  { name: 'Cutter', secure: 'cccccccccccccccccccc', id: 'c3'.repeat(32), job: 'printing' }
]

async function hostedPage (page: Page) {
  await page.route(`${HOSTED}/**`, async route => {
    const url = new URL(route.request().url())
    const response = await fetchHosted(route, `http://localhost:${VITE_PORT}${url.pathname}${url.search}`)
    if (url.pathname !== '/config.json') return route.fulfill({ response })
    const config = await response.json()
    config.blacklist = [...(config.blacklist ?? []), 'localhost', '127.0.0.1']
    config.endpoints = []
    return route.fulfill({ response, json: config })
  })
}

async function seed (page: Page, refuse: string[] = []) {
  const asked: Record<string, number> = {}
  await page.route(`${CONSOLE}/v1/printers`, route => route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify({ printers: [] }) }))
  await page.route(`${CONSOLE}/v1/fleet/layout`, route => route.request().method() === 'OPTIONS'
    ? route.fulfill({ status: 204, headers: CORS })
    : route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify({ layout: { groups: [] } }) }))
  // The service puts all three beside this browser, which is what made their tiles read "On this network".
  await page.route(`${CONSOLE}/v1/links/nearby`, route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: CORS,
    body: JSON.stringify({ printers: PRINTERS.map(p => ({ printer_id: p.id, name: p.name, model: 'M1', linked: true, local_addrs: [], secure_name: `${p.secure}.muonlan.net` })) })
  }))
  await page.route(/^https:\/\/[a-z]{20}\.muonlan\.net\/.*/, route => {
    const url = new URL(route.request().url())
    const printer = PRINTERS.find(p => url.hostname.startsWith(p.secure))
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    if (!printer || !url.pathname.startsWith('/printer/objects/query')) return route.fulfill({ status: 404, headers: CORS })
    asked[printer.name] = (asked[printer.name] ?? 0) + 1
    if (refuse.includes(printer.name)) return route.abort('connectionrefused')
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: CORS,
      body: JSON.stringify({ result: { status: { webhooks: { state: 'ready' }, print_stats: { state: printer.job, filename: printer.job === 'standby' ? '' : 'part.gcode' } } } })
    })
  })
  await page.addInitScript(list => {
    localStorage.setItem('appInstances', JSON.stringify(list.map(p => ({
      name: p.name, apiUrl: `https://${p.secure}.muonlan.net`, socketUrl: `wss://${p.secure}.muonlan.net/websocket`, active: false, endpointId: p.id
    }))))
  }, PRINTERS)
  const access = await addressMode(page)
  await lna(page, access)
  await hostedPage(page)
  await page.goto(`${HOSTED}/`)
  await ready(page)
  return { asked, access }
}

const tile = (page: Page, name: string) => page.locator('.tile').filter({ hasText: name }).first()

/** Without a grant the list never polls, even for a secure name. Opening one is still possible. */
async function expectUnchecked (page: Page, asked: Record<string, number>) {
  for (const p of PRINTERS) {
    const card = tile(page, p.name)
    await expect(card).toContainText("This browser can't check")
    await expect(card).toContainText('Open it to connect')
    await expect(card).not.toContainText(/Connecting|Not reachable|Permission needed/)
  }
  expect(asked).toEqual({})
  await expectNoPlainRequests(page)
}

test.describe('Saved secure-name printers get a status read on the https page (KAN-9445)', () => {
  test('three saved printers, none open: every tile shows its real state within 15 s, none on Connecting', async ({ page }) => {
    const { asked, access } = await seed(page)
    if (access === 'native') return expectUnchecked(page, asked)
    await expect(tile(page, 'Newt')).toContainText('Ready', { timeout: 15_000 })
    await expect(tile(page, 'Bradawl')).toContainText('Paused', { timeout: 15_000 })
    await expect(tile(page, 'Cutter')).toContainText(/Printing|\d+%/, { timeout: 15_000 })
    for (const p of PRINTERS) {
      await expect(tile(page, p.name)).not.toContainText('Connecting')
      expect(asked[p.name]).toBeGreaterThan(0)
    }
  })

  test('one printer refuses its status read: it reads Not reachable within 8 s (before the 20 s Connecting limit), never On this network for ever', async ({ page }) => {
    const { asked, access } = await seed(page, ['Cutter'])
    if (access === 'native') return expectUnchecked(page, asked)
    await expect(tile(page, 'Newt')).toContainText('Ready', { timeout: 15_000 })
    await expect(tile(page, 'Bradawl')).toContainText('Paused', { timeout: 15_000 })
    await expect(tile(page, 'Cutter')).toContainText('Not reachable', { timeout: 8_000 })
    await expect(tile(page, 'Cutter')).not.toContainText('On this network')
  })
})

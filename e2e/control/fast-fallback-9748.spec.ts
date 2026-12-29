/**
 * KAN-9748: a router with DNS rebinding protection never resolves `<label>.muonlan.net`. The next permitted route starts
 * after the name's short head start, so the first temperature does not wait for the name's probe (8 s) to run out. Both
 * ways a name can fail: at once, and by hanging. The page is the hosted one; the printer is the mock printer.
 *
 * Chromium has Local Network Access (the plain address); WebKit has not (Muon3D's relay, or a line saying what to do).
 * Run both: npx playwright test -c e2e/playwright.fast-fallback.config.ts
 */
import type { Page } from '@playwright/test'
import NodeSocket from 'ws'
import { test, expect } from '../fixtures'
import { CONSOLE } from '../fakes/console'
import { idle, lna, lanAsks } from '../fakes/lna'
import { ROUTE_PRINTER, routeCounts, useAllRoutes } from '../fakes/routes'
import { MOCK_PORT, VITE_PORT } from '../ports'
import { PRESETS, usePrinter } from './printer'

test.use({ serviceWorkers: 'block', signedIn: true })

const HOSTED = 'https://control.e2e.test'
const SECURE = 'abcdefghijklmnopqrst.muonlan.net'
const IP = '192.168.1.20'
const SLUG = 'boxwood-367a'
/**
 * From the first ask of the secure name to a temperature on the screen. The target is 2.5 s (1 to 2 s measured), but a
 * loaded runner adds seconds to loading the page; this only has to tell it from a wait for the name's probe (15 s).
 */
const LIMIT_MS = 7000

type Shape = 'fails at once' | 'hangs'

/** The hosted page, the printer beside this browser, and a secure name the router drops. Returns when it was first asked. */
async function hosted (page: Page, shape: Shape) {
  const name = { askedAt: 0 }
  await page.route(`${HOSTED}/**`, async route => {
    const url = new URL(route.request().url())
    // The relay stand-in (fakes/routes) answers for the client's own module.
    if (/muon_link_web\.js$/.test(url.pathname)) return route.fallback()
    const response = await route.fetch({ url: `http://localhost:${VITE_PORT}${url.pathname}${url.search}` })
    if (url.pathname !== '/config.json') return route.fulfill({ response })
    const config = await response.json()
    config.blacklist = [...(config.blacklist ?? []), url.hostname, 'localhost', '127.0.0.1']
    config.endpoints = []
    return route.fulfill({ response, json: config })
  })
  await page.route(/^https:\/\/[a-z2-7]{20}\.muonlan\.net\/.*/, route => {
    name.askedAt ||= Date.now()
    // A hung name is never answered: the page's own limit ends it.
    if (shape === 'fails at once') return route.abort('namenotresolved')
  })
  await page.route(`${CONSOLE}/v1/links/nearby`, route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key' },
    body: JSON.stringify({
      printers: [{ printer_id: ROUTE_PRINTER.id, name: ROUTE_PRINTER.name, model: 'M1', linked: true, local_addrs: [IP], secure_name: SECURE }]
    })
  }))
  return name
}

/** Where the relay stand-in asks the mock printer: an https name, which no engine blocks from the https page. */
const BEHIND_RELAY = 'https://mock.e2e.test'

async function relayReachesMock (page: Page) {
  await page.route(`${BEHIND_RELAY}/**`, async route => {
    const url = new URL(route.request().url())
    try {
      const response = await route.fetch({ url: `http://localhost:${MOCK_PORT}${url.pathname}${url.search}` })
      await route.fulfill({ response, headers: { ...response.headers(), 'access-control-allow-origin': '*' } })
    } catch {
      await route.abort().catch(() => {})
    }
  })
  await page.routeWebSocket(/^wss:\/\/mock\.e2e\.test\/websocket/, ws => {
    const server = new NodeSocket(`ws://localhost:${MOCK_PORT}/websocket`)
    const waiting: Array<string | Buffer> = []
    server.on('open', () => { for (const m of waiting.splice(0)) server.send(m) })
    server.on('message', (data, binary) => ws.send(binary ? (data as Buffer) : idle(data.toString())))
    server.on('close', () => { ws.close().catch(() => {}) })
    server.on('error', () => { ws.close().catch(() => {}) })
    ws.onMessage(message => { if (server.readyState === NodeSocket.OPEN) server.send(message); else waiting.push(message) })
    ws.onClose(() => server.close())
  })
}

/** A printer this browser saved at its plain address, chosen without encryption in this tab a moment ago. */
async function savedPlain (page: Page) {
  await page.addInitScript(([id, ip, label]) => {
    if (location.hostname !== 'control.e2e.test' || sessionStorage.getItem('seeded')) return
    sessionStorage.setItem('seeded', '1')
    localStorage.setItem('appInstances', JSON.stringify([{ name: label, apiUrl: `http://${ip}`, socketUrl: `ws://${ip}/websocket`, active: true, endpointId: id }]))
    // "Connect anyway", pressed in this tab a moment ago (KAN-13413).
    sessionStorage.setItem('muon.plainChoice', JSON.stringify({ [id.toLowerCase()]: { at: Date.now(), hosts: null } }))
  }, [ROUTE_PRINTER.id, IP, ROUTE_PRINTER.name] as const)
}

const temperature = (page: Page) => page.getByText(/\d+\.\d\s*°/).first()

async function timeToTemperature (page: Page, name: { askedAt: number }, label: string, limit = LIMIT_MS) {
  await expect(temperature(page)).toBeVisible({ timeout: 30_000 })
  const ms = Date.now() - name.askedAt
  console.log(`KAN-9748 ${test.info().project.name} ${label}: ${ms} ms from the secure name to a temperature`)
  expect(name.askedAt).toBeGreaterThan(0)
  expect(ms).toBeLessThan(limit)
}

for (const shape of ['fails at once', 'hangs'] as const) {
  test.describe(`the secure name ${shape}`, () => {
    test('a saved printer chosen without encryption a moment ago shows a temperature quickly', async ({ page, account, browserName }) => {
      test.skip(browserName !== 'chromium', 'Only Chromium has a plain address from https')
      await useAllRoutes(page, account)
      account.printers = []
      await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
      await lna(page, 'granted', IP)
      // After lna, so it answers first: the printer at the address is the one saved.
      await page.route(`http://localhost:${MOCK_PORT}/server/muon/identity`, route => route.fulfill({
        json: { name: ROUTE_PRINTER.name, display: ROUTE_PRINTER.name, endpoint_id: ROUTE_PRINTER.id, derived_name: 'boxwood', suffix: '367a' },
        headers: { 'access-control-allow-origin': '*' }
      }))
      const name = await hosted(page, shape)
      await savedPlain(page)
      await page.goto(`${HOSTED}/${SLUG}`)
      // A name that hangs has its five seconds before anything without encryption (KAN-13413).
      await timeToTemperature(page, name, `plain, ${shape}`, shape === 'hangs' ? LIMIT_MS + 5000 : LIMIT_MS)
      expect((await lanAsks(page)).some(a => a.url.startsWith('ws://'))).toBe(true)
      // The page itself never left the hosted site.
      expect(new URL(page.url()).origin).toBe(HOSTED)
    })

    test('a printer on the account shows a temperature quickly over the cloud, with no plain request', async ({ page, account }) => {
      await useAllRoutes(page, account, { printer: BEHIND_RELAY })
      ;(account.printers[0] as unknown as { secure_name: string }).secure_name = SECURE
      await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
      await relayReachesMock(page)
      const name = await hosted(page, shape)
      await page.goto(`${HOSTED}/${SLUG}`)
      await timeToTemperature(page, name, `relay, ${shape}`)
      expect((await routeCounts(page)).routes).toContain('cloud')
      expect(new URL(page.url()).origin).toBe(HOSTED)
    })

    test('without Local Network Access, a printer on no account says what to do', async ({ page, account, browserName }) => {
      test.skip(browserName !== 'webkit', 'Safari’s case')
      await useAllRoutes(page, account)
      account.printers = []
      const name = await hosted(page, shape)
      await savedPlain(page)
      await page.goto(`${HOSTED}/${SLUG}`)
      // At once for a name that does not resolve. A name that never answers may be a weak link: asked twice, then said so.
      const line = shape === 'hangs' ? /answers slowly/ : /secure address isn.t answering in this browser/
      await expect(page.getByText(line).first()).toBeVisible({ timeout: 40_000 })
      const ms = Date.now() - name.askedAt
      console.log(`KAN-9748 ${test.info().project.name} no account, ${shape}: ${ms} ms from the secure name to the line`)
      if (shape === 'fails at once') expect(ms).toBeLessThan(LIMIT_MS)
      else await expect(page.getByTestId('printer-opening-retry')).toHaveText('Try again')
    })
  })
}

// KAN-14835: measure actual paint, one request and a real handoff, including
// the engines where a speculative socket can delay a stop on the same host.
test('KAN-14835: the working relay survives a stale name and one address check', async ({ page, account, browserName }, info) => {
  await useAllRoutes(page, account, { printer: BEHIND_RELAY })
  Object.assign(account.printers[0], { secure_name: SECURE })
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await relayReachesMock(page)
  const name = await hosted(page, 'fails at once')
  const calls: number[] = []
  const probes: number[] = []
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'POST' }
  await page.route(`${CONSOLE}/v1/printers/${ROUTE_PRINTER.id}/address-check`, async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    expect(route.request().method()).toBe('POST')
    expect(route.request().postData()).toBeNull()
    calls.push(await page.evaluate(() => Date.now()))
    await route.fulfill({ json: { result: 'asked' }, headers })
  })
  await page.route(`https://${SECURE}/**`, async route => {
    if (!calls.length) return route.fallback()
    probes.push(await page.evaluate(() => Date.now()))
    const url = new URL(route.request().url())
    if (url.pathname === '/server/muon/identity') return route.fulfill({ json: { result: { endpoint_id: ROUTE_PRINTER.id } }, headers })
    const response = await route.fetch({ url: `http://localhost:${MOCK_PORT}${url.pathname}${url.search}` })
    await route.fulfill({ response, headers: { ...response.headers(), ...headers } })
  })
  let local = 0
  await page.routeWebSocket(`wss://${SECURE}/websocket**`, socket => {
    local++
    const server = new NodeSocket(`ws://localhost:${MOCK_PORT}/websocket`)
    const waiting: Array<string | Buffer> = []
    server.on('open', () => { for (const message of waiting.splice(0)) server.send(message) })
    server.on('message', data => socket.send(idle(data.toString())))
    server.on('close', () => { socket.close().catch(() => {}) })
    server.on('error', () => { socket.close().catch(() => {}) })
    socket.onMessage(message => { if (server.readyState === NodeSocket.OPEN) server.send(message); else waiting.push(message) })
    socket.onClose(() => server.close())
  })
  await page.clock.install()
  await page.goto(`${HOSTED}/${SLUG}`)
  await timeToTemperature(page, name, 'KAN-14835')
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  info.annotations.push({ type: 'relay-temperature-paint-ms', description: String(Date.now() - name.askedAt) })
  await expect.poll(() => calls.length).toBe(1)
  const before = page.url()
  await page.evaluate(() => { document.documentElement.dataset.continuity = 'same' })
  await page.clock.fastForward(50000)
  expect(probes).toHaveLength(0)
  await expect(temperature(page)).toBeVisible()
  await expect(page.getByTestId('connection-offline')).toHaveCount(0)
  await page.clock.runFor(11000)
  await expect.poll(() => probes.length).toBeGreaterThan(0)
  expect(probes[0] - calls[0]).toBeGreaterThanOrEqual(60000)
  if (browserName === 'chromium') {
    await expect.poll(() => page.evaluate(async () => {
      const actions = await import(/* @vite-ignore */ ['', 'e2e', 'fakes', 'routeActions.ts'].join('/'))
      return actions.where()
    }), { timeout: 25000 }).toMatchObject({ apiUrl: 'https://' + SECURE, socketOpen: true })
    expect(local).toBeGreaterThanOrEqual(2)
    await expect(temperature(page)).toBeVisible()
  } else expect(local).toBe(0)
  expect(calls).toHaveLength(1)
  expect(page.url()).toBe(before)
  expect(await page.locator('html').getAttribute('data-continuity')).toBe('same')
})

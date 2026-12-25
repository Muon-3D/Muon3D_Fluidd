/**
 * KAN-12763: a printer saved only at `https://<label>.muonlan.net`, on a network whose DNS drops that name. The page load
 * used to start on the entry, say "Can't reach" and try nothing else. The page is the hosted one; the printer the mock.
 */
import type { Page } from '@playwright/test'
import NodeSocket from 'ws'
import { test, expect, ready, goToAllPrinters } from '../fixtures'
import { CONSOLE } from '../fakes/console'
import { answersStop, expectOnlyWho, expectStopSent, idle, lna, lanAsks } from '../fakes/lna'
import { ROUTE_PRINTER, routeCounts, useAllRoutes } from '../fakes/routes'
import { MOCK_PORT, VITE_PORT } from '../ports'
import { PRESETS, usePrinter } from './printer'
import { headerStop, pressStop } from './stop-press'

test.use({ serviceWorkers: 'block', signedIn: true })

const HOSTED = 'https://control.e2e.test'
const SECURE = 'abcdefghijklmnopqrst.muonlan.net'
const IP = '192.168.1.20'
const SLUG = 'boxwood-367a'
/** A loaded runner adds seconds; this only has to tell it from waiting on the name's probe. */
const LIMIT_MS = 7000

/** The hosted page, the printer beside this browser, and a secure name the router drops. Returns when it was first asked. */
async function hosted (page: Page) {
  const name = { askedAt: 0 }
  await page.route(`${HOSTED}/**`, async route => {
    const url = new URL(route.request().url())
    // The relay stand-in (fakes/routes) answers for the client's own module.
    if (/muon_link_web\.js$/.test(url.pathname)) return route.fallback()
    const response = await route.fetch({ url: `http://127.0.0.1:${VITE_PORT}${url.pathname}${url.search}` })
    if (url.pathname !== '/config.json') return route.fulfill({ response })
    const config = await response.json()
    config.blacklist = [...(config.blacklist ?? []), url.hostname, 'localhost', '127.0.0.1']
    config.endpoints = []
    return route.fulfill({ response, json: config })
  })
  await page.route(/^https:\/\/[a-z2-7]{20}\.muonlan\.net\/.*/, route => {
    name.askedAt ||= Date.now()
    return route.abort('namenotresolved')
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

async function behind (page: Page, origin: string, socket: RegExp) {
  await page.route(`${origin}/**`, async route => {
    const url = new URL(route.request().url())
    try {
      const response = await route.fetch({ url: `http://127.0.0.1:${MOCK_PORT}${url.pathname}${url.search}` })
      await route.fulfill({ response, headers: { ...response.headers(), 'access-control-allow-origin': '*' } })
    } catch {
      await route.abort().catch(() => {})
    }
  })
  await page.routeWebSocket(socket, ws => {
    const server = new NodeSocket(`ws://127.0.0.1:${MOCK_PORT}/websocket`)
    const waiting: Array<string | Buffer> = []
    server.on('open', () => { for (const m of waiting.splice(0)) server.send(m) })
    server.on('message', (data, binary) => ws.send(binary ? (data as Buffer) : idle(data.toString())))
    server.on('close', () => { ws.close().catch(() => {}) })
    server.on('error', () => { ws.close().catch(() => {}) })
    ws.onMessage(message => { if (server.readyState === NodeSocket.OPEN) server.send(message); else waiting.push(message) })
    ws.onClose(() => server.close())
  })
}

const relayReachesMock = (page: Page) => behind(page, BEHIND_RELAY, /^wss:\/\/mock\.e2e\.test\/websocket/)

/** A printer this browser saved by its secure name alone; `chosen`: "Connect anyway" was pressed for it in this tab. */
async function savedByName (page: Page, chosen: boolean) {
  await page.addInitScript(([id, name, label, before]) => {
    if (location.hostname !== 'control.e2e.test' || sessionStorage.getItem('seeded')) return
    sessionStorage.setItem('seeded', '1')
    localStorage.setItem('appInstances', JSON.stringify([{ name: label, apiUrl: `https://${name}`, socketUrl: `wss://${name}/websocket`, active: true, endpointId: id }]))
    // "Connect anyway", pressed in this tab a moment ago (KAN-13413).
    if (before) sessionStorage.setItem('muon.plainChoice', JSON.stringify({ [(id as string).toLowerCase()]: { at: Date.now(), hosts: null } }))
  }, [ROUTE_PRINTER.id, SECURE, ROUTE_PRINTER.name, chosen] as const)
}

/** An unlinked printer at its address, saying it is the one saved. */
async function atItsAddress (page: Page) {
  const identity = { name: ROUTE_PRINTER.name, display: ROUTE_PRINTER.name, endpoint_id: ROUTE_PRINTER.id, derived_name: 'boxwood', suffix: '367a' }
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await lna(page, 'granted', IP, identity)
  await page.route(`http://localhost:${MOCK_PORT}/server/muon/identity`, route => route.fulfill({
    json: identity,
    headers: { 'access-control-allow-origin': '*' }
  }))
}

const temperature = (page: Page) => page.getByText(/\d+\.\d\s*°/).first()
const BY_ADDRESS = 'Connected on your network, without encryption'

/** The stop is pressed on the plain route, and the page says the printer took it. */
async function stops (page: Page) {
  await pressStop(page)
  // Its saved name, which the header shows too: only a name discovery or the network made is shortened.
  await expect(page.getByTestId('stop-notice')).toContainText(`${ROUTE_PRINTER.name} stopped.`)
}

/** A wide screen names the route: never as a secure one. A phone's header has no room for it. */
async function saysNotEncrypted (page: Page) {
  if ((page.viewportSize()?.width ?? 0) < 600) return
  await expect(page.getByText(BY_ADDRESS).first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'Connected locally', exact: true })).toHaveCount(0)
}

test.describe('saved by its secure name, on a network that hides the name', () => {
  test('chosen in this tab a moment ago: the page opens it that way, and says it is not encrypted', async ({ page, account, browserName }) => {
    test.skip(browserName !== 'chromium', 'Only Chromium has a plain address from https')
    await useAllRoutes(page, account)
    account.printers = []
    await atItsAddress(page)
    const name = await hosted(page)
    await savedByName(page, true)
    await page.goto(`${HOSTED}/${SLUG}`)
    await expect(temperature(page)).toBeVisible({ timeout: 30_000 })
    const ms = Date.now() - name.askedAt
    console.log(`KAN-12763 ${test.info().project.name}: ${ms} ms from the secure name to a temperature, by address`)
    expect(ms).toBeLessThan(LIMIT_MS)
    const asked = (await lanAsks(page)).map(a => a.url)
    expect(asked.findIndex(url => url.startsWith('ws://'))).toBeGreaterThan(asked.findIndex(url => url.endsWith('/server/muon/identity')))
    await saysNotEncrypted(page)
    await expect(page.getByText(/switched on/)).toHaveCount(0)
    expect(new URL(page.url()).origin).toBe(HOSTED)
    await stops(page)
  })

  test('no choice made: the reason and two buttons, the stop at hand; nothing plain is opened until "Connect anyway" (KAN-13413)', async ({ page, account, browserName }) => {
    test.skip(browserName !== 'chromium', 'Only Chromium has a plain address from https')
    await useAllRoutes(page, account)
    account.printers = []
    await atItsAddress(page)
    await hosted(page)
    await savedByName(page, false)
    await page.goto(`${HOSTED}/${SLUG}`)
    await expect(page.getByTestId('printer-opening-insecure')).toContainText('opened securely over this network', { timeout: 30_000 })
    await expect(page.getByTestId('printer-opening-fix')).not.toBeEmpty()
    await expect(page.getByTestId('printer-opening-risk')).toBeVisible()
    await expect(page.getByTestId('printer-opening-kept')).toContainText('for an hour')
    await expect(page.getByTestId('printer-opening-link')).toBeVisible()
    await expect(page.getByText(/switched on/)).toHaveCount(0)
    await expect(headerStop(page)).toBeVisible()
    // It was asked who it is, and nothing was opened.
    await expectOnlyWho(page)
    await page.getByTestId('printer-opening-retry').click()
    await expect(page.getByTestId('printer-opening-anyway')).toBeVisible({ timeout: 30_000 })
    await expectOnlyWho(page)
    await page.getByRole('button', { name: 'Connect anyway' }).click()
    await expect(temperature(page)).toBeVisible({ timeout: 30_000 })
    await saysNotEncrypted(page)
    await stops(page)
  })

  test('the emergency stop on that page goes to the printer without "Connect anyway" (KAN-13413)', async ({ page, account, browserName }) => {
    test.skip(browserName !== 'chromium', 'Only Chromium has a plain address from https')
    await useAllRoutes(page, account)
    account.printers = []
    await atItsAddress(page)
    const arrived = await answersStop(page)
    await hosted(page)
    await savedByName(page, false)
    await page.goto(`${HOSTED}/${SLUG}`)
    await expect(page.getByTestId('printer-opening-anyway')).toBeVisible({ timeout: 30_000 })
    await pressStop(page)
    // Sent to its plain address and taken there, not only through Muon3D; then the words for confirmed.
    await expectStopSent(page, arrived, IP)
    // Not open yet, so it is named by its page's address, without the four characters.
    await expect(page.getByTestId('stop-notice')).toContainText(/Boxwood( 367a)? stopped\./)
    await expectOnlyWho(page, { stop: true })
    await expect(page.getByTestId('printer-opening-anyway')).toBeVisible()
  })

  test('loaded at "/": the last printer is still opened', async ({ page, account, browserName }) => {
    test.skip(browserName !== 'chromium', 'Only Chromium has a plain address from https')
    await useAllRoutes(page, account)
    account.printers = []
    await atItsAddress(page)
    await hosted(page)
    await savedByName(page, true)
    await page.goto(`${HOSTED}/`)
    await expect.poll(async () => (await lanAsks(page)).some(a => a.url.startsWith(`ws://${IP}`)), { timeout: 30_000 }).toBe(true)
  })

  test('an account printer is opened over the cloud, with no plain request', async ({ page, account }) => {
    await useAllRoutes(page, account, { printer: BEHIND_RELAY })
    ;(account.printers[0] as unknown as { secure_name: string }).secure_name = SECURE
    await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    await relayReachesMock(page)
    const name = await hosted(page)
    await savedByName(page, false)
    await page.goto(`${HOSTED}/${SLUG}`)
    await expect(temperature(page)).toBeVisible({ timeout: 30_000 })
    expect(Date.now() - name.askedAt).toBeLessThan(LIMIT_MS)
    expect((await routeCounts(page)).routes).toContain('cloud')
    await expect(page.getByText(BY_ADDRESS)).toHaveCount(0)
  })

  /** Muon3D's client, whose dial fails or never comes back. Registered after useAllRoutes', so it answers instead. */
  const relay = (page: Page, how: 'errors' | 'never answers') => page.route(/muon_link_web\.js(\\?.*)?$/, route => route.fulfill({
    status: 200,
    contentType: 'text/javascript',
    body: `export default async function init () {}
      class Endpoint {
        endpointId () { return 'e2e' }
        secretKey () { return new Uint8Array(32).fill(7) }
        pinBluetooth () {}
        connect () { return ${how === 'errors' ? "Promise.reject(new Error('No path to the printer: the relay is unreachable'))" : 'new Promise(() => {})'} }
        async close () {}
      }
      export const MuonEndpoint = { async create () { return new Endpoint() } }`
  }))

  for (const how of ['errors', 'never answers'] as const) {
    test(`an account printer whose Muon3D route ${how}, chosen in this tab a moment ago: it ends at the address`, async ({ page, account, browserName }) => {
      test.skip(browserName !== 'chromium', 'Only Chromium has a plain address from https')
      await useAllRoutes(page, account)
      ;(account.printers[0] as unknown as { secure_name: string }).secure_name = SECURE
      await relay(page, how)
      await atItsAddress(page)
      await hosted(page)
      await savedByName(page, true)
      await page.goto(`${HOSTED}/${SLUG}`)
      // A dial that never comes back is given up after the open's own 30 s.
      await expect(temperature(page)).toBeVisible({ timeout: 60_000 })
      await saysNotEncrypted(page)
      await stops(page)
    })
  }

  test('an account printer whose Muon3D route errors, no choice made: the reason and the button', async ({ page, account, browserName }) => {
    test.skip(browserName !== 'chromium', 'Only Chromium has a plain address from https')
    await useAllRoutes(page, account)
    ;(account.printers[0] as unknown as { secure_name: string }).secure_name = SECURE
    await relay(page, 'errors')
    await atItsAddress(page)
    await hosted(page)
    await savedByName(page, false)
    await page.goto(`${HOSTED}/${SLUG}`)
    await expect(page.getByRole('button', { name: 'Connect anyway' })).toBeVisible({ timeout: 30_000 })
    await expectOnlyWho(page)
    await page.getByRole('button', { name: 'Connect anyway' }).click()
    await expect(temperature(page)).toBeVisible({ timeout: 30_000 })
    await saysNotEncrypted(page)
    await stops(page)
  })

  test('an address that does not answer: no socket is opened, so the page loses nothing', async ({ page, account, browserName }) => {
    test.skip(browserName !== 'chromium', 'Only Chromium has a plain address from https')
    await useAllRoutes(page, account)
    account.printers = []
    await atItsAddress(page)
    await page.route(`http://localhost:${MOCK_PORT}/server/muon/identity`, route => route.abort('connectionrefused'))
    await hosted(page)
    await savedByName(page, true)
    await page.goto(`${HOSTED}/${SLUG}`)
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible({ timeout: 40_000 })
    const asked = (await lanAsks(page)).map(a => a.url)
    expect(asked.length).toBeGreaterThan(0)
    expect(asked.filter(url => url.startsWith('ws://'))).toEqual([])
  })

  test('the name never answers: the page starts anyway, "Try again" asks for nothing plain, then the button does', async ({ page, account, browserName }) => {
    test.skip(browserName !== 'chromium', 'Only Chromium has a plain address from https')
    test.setTimeout(150_000)
    await useAllRoutes(page, account)
    account.printers = []
    await atItsAddress(page)
    await hosted(page)
    // Registered after the page's own dropped name, so it answers first: by never answering.
    await page.route(new RegExp(`^https://${SECURE}/`), () => {})
    await savedByName(page, false)
    await page.goto(`${HOSTED}/${SLUG}`)
    // Past the 700 ms the start waits, the printer's own page is up and says so.
    await expect(page.getByText(/Still trying to reach/)).toBeVisible({ timeout: 20_000 })
    await page.getByTestId('printer-opening-retry').click()
    await expect(page.getByRole('button', { name: 'Connect anyway' })).toBeVisible({ timeout: 70_000 })
    await expectOnlyWho(page)
    await page.getByRole('button', { name: 'Connect anyway' }).click()
    await expect(temperature(page)).toBeVisible({ timeout: 60_000 })
  })

  test('left while opening and opened again: "Connect anyway" shows the printer within 3 s', async ({ page, account, browserName }) => {
    test.skip(browserName !== 'chromium', 'Only Chromium has a plain address from https')
    test.setTimeout(150_000)
    await useAllRoutes(page, account)
    account.printers = []
    await atItsAddress(page)
    await hosted(page)
    // Never answers, so each opening is still under way when the person acts.
    await page.route(new RegExp(`^https://${SECURE}/`), () => {})
    await savedByName(page, false)
    await page.goto(`${HOSTED}/${SLUG}`)
    await ready(page)
    await expect(page.getByText(/Still trying to reach/)).toBeVisible({ timeout: 20_000 })
    await goToAllPrinters(page)
    await expect(page).toHaveURL(`${HOSTED}/`)
    await page.evaluate(path => {
      history.pushState(null, '', path)
      dispatchEvent(new PopStateEvent('popstate'))
    }, `/${SLUG}`)
    await expect(page.getByRole('button', { name: 'Connect anyway' })).toBeVisible({ timeout: 70_000 })
    await page.getByRole('button', { name: 'Connect anyway' }).click()
    await expect(temperature(page)).toBeVisible({ timeout: 3000 })
  })

  test('the name answering: the page starts on it, as before', async ({ page, account, browserName }) => {
    test.skip(browserName !== 'chromium', 'The stand-in for the secure name')
    await useAllRoutes(page, account)
    account.printers = []
    const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    await hosted(page)
    // Registered after the page's own dropped name, so it answers: the mock printer behind the secure name.
    await behind(page, `https://${SECURE}`, new RegExp(`^wss://${SECURE}/websocket`))
    // It is the saved printer: the bare mock names another id, and Control ends a connection to another printer.
    const identity = { name: ROUTE_PRINTER.name, display: ROUTE_PRINTER.name, endpoint_id: ROUTE_PRINTER.id, derived_name: 'boxwood', suffix: '367a' }
    printer.state.answers['server.muon.identity'] = identity
    await page.route(`https://${SECURE}/server/muon/identity`, route => route.fulfill({
      json: identity,
      headers: { 'access-control-allow-origin': '*' }
    }))
    // Chosen without encryption a moment ago: a start on the name ends that choice.
    await savedByName(page, true)
    await page.goto(`${HOSTED}/${SLUG}`)
    await expect(temperature(page)).toBeVisible({ timeout: 30_000 })
    await expect(page.getByText(BY_ADDRESS)).toHaveCount(0)
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('muon.plainChoice') ?? '{}')).toBe('{}')
    expect(await page.evaluate(() => JSON.parse(localStorage.appInstances)[0].apiUrl)).toBe(`https://${SECURE}`)
  })
})

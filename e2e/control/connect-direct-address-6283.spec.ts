/**
 * KAN-6283, Recommendation A and B (Jack, 25 Nov): the router's DNS rebinding protection drops
 * `<id>.muonlan.net`, so the secure name never resolves. Where the browser has Local Network Access (Chrome,
 * Edge 142+) Control connects to the printer's LAN address IN PLACE, on control.muon3d.com, and says "Connected
 * on your network, without encryption". Without that permission the list says what failed and
 * offers the routes this browser can use.
 *
 * The page is served at an https origin the way connect-local-fallback-6283.spec.ts does. The printer's secure
 * name never resolves; the LAN address is the mock printer (e2e/fakes/lna.ts), and what the page asked of any
 * LAN-looking address is recorded, so "never tried" is something the specs can say. Both the desktop and the phone
 * project run it, and every click goes through the same buttons a phone has.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready, goToAllPrinters } from '../fixtures'
import { fetchHosted } from '../module-cache'
import { CONSOLE } from '../fakes/console'
import { allowDirectHttp, expectOnlyWho, lna, lanAsks, type LnaMode } from '../fakes/lna'
import { muon3dOutOfReach, ROUTE_PRINTER, useAllRoutes } from '../fakes/routes'
import { MOCK_PORT, VITE_PORT } from '../ports'
import { addressRoutes, expectBoxwoodFallback } from './address-fallback'
import { PRESETS, usePrinter } from './printer'

test.use({ serviceWorkers: 'block', signedIn: true })

const HOSTED = 'https://control.e2e.test'
const SECURE = 'abcdefghijklmnopqrst.muonlan.net'
const IP = '192.168.1.20'
const MOCK = `http://localhost:${MOCK_PORT}`
const PREPROMPT = 'Chrome will ask to allow access to devices on your local network. Allow it to connect directly.'
const item = (page: Page, name: string) => page.locator('.v-list-item').getByText(name, { exact: true })

async function hostedPage (page: Page) {
  await page.route(`${HOSTED}/**`, async route => {
    const url = new URL(route.request().url())
    const response = await fetchHosted(route, `http://localhost:${VITE_PORT}${url.pathname}${url.search}`)
    if (url.pathname !== '/config.json') return route.fulfill({ response })
    const config = await response.json()
    config.blacklist = [...(config.blacklist ?? []), url.hostname, 'localhost', '127.0.0.1']
    config.endpoints = [MOCK]
    return route.fulfill({ response, json: config })
  })
}

async function nearby (page: Page, addrs: string[]) {
  await page.route(`${CONSOLE}/v1/links/nearby`, route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key' },
    body: JSON.stringify({
      printers: [{ printer_id: ROUTE_PRINTER.id, name: ROUTE_PRINTER.name, model: 'M1', linked: true, local_addrs: addrs, secure_name: SECURE }]
    })
  }))
}

/** The printer says who it is. `gate` holds the answer until the spec lets it go (the browser's question is open). */
async function identity (page: Page, id: string, gate?: Promise<void>) {
  await page.route(`${MOCK}/server/muon/identity`, async route => {
    if (gate) await gate
    await route.fulfill({
      json: { name: ROUTE_PRINTER.name, display: ROUTE_PRINTER.name, endpoint_id: id, derived_name: 'boxwood', suffix: '367a' },
      headers: { 'access-control-allow-origin': '*' }
    })
  })
}

/**
 * `who`: what the printer at the address says it is. Registered after the mock printer's own routes, so it answers first.
 * `muon3d`: what becomes of an open over Muon3D for a printer the account does not see online. 'fails' at once, or
 * 'hangs': the real client, whose dial of the test's relay gets no answer.
 */
async function start (page: Page, account: Parameters<typeof useAllRoutes>[1], mode: LnaMode, addrs: string[], who?: { id: string, gate?: Promise<void> }, muon3d?: 'fails' | 'hangs') {
  const access = await addressRoutes(page, account, mode)
  account.printers[0].online = !muon3d
  ;(account.printers[0] as unknown as { secure_name: string }).secure_name = SECURE
  // The name never resolves: the router drops it.
  await page.route(/^https:\/\/[a-z2-7]{20}\.muonlan\.net\/.*/, route => route.abort('namenotresolved'))
  await nearby(page, addrs)
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  // After the mock printer's own socket route: the page's socket must reach it by the address it was rewritten to.
  await lna(page, access, IP)
  if (who) await identity(page, who.id, who.gate)
  await hostedPage(page)
  if (muon3d === 'fails') await muon3dOutOfReach(page)
  await page.goto(`${HOSTED}/`)
  await ready(page)
  if (access !== 'native') await allowDirectHttp(page)
  return access
}

async function connectLocally (page: Page) {
  await page.getByTestId('view-list').click()
  await page.getByRole('button', { name: `Options for ${ROUTE_PRINTER.name}`, exact: true }).first().click()
  await item(page, 'Connect locally').click()
}

function consoleOf (page: Page) {
  const seen: string[] = []
  page.on('console', m => { if (['error', 'warning'].includes(m.type())) seen.push(m.text().slice(0, 200)) })
  page.on('pageerror', e => seen.push(`pageerror ${e.message}`.slice(0, 200)))
  page.on('websocket', w => {
    seen.push(`ws ${w.url()}`.slice(0, 120))
    w.on('close', () => seen.push(`ws closed ${w.url()}`.slice(0, 120)))
    w.on('socketerror', e => seen.push(`ws error ${e}`.slice(0, 160)))
    w.on('framereceived', f => seen.push(`ws frame ${String(f.payload).slice(0, 60)}`))
  })
  return seen
}

/** No problem is showing; when one is, the failure says what it is, what the page asked of the LAN and what the console said. */
async function expectConnected (page: Page, seen: string[]) {
  await expect.poll(async () => {
    const problem = await page.getByTestId('route-problem-line').allTextContents()
    if (!problem.length) return 'none'
    const why = await page.evaluate(async () => {
      const m = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'activate.ts'].join('/'))
      return m.activationState.error
    }).catch(() => 'unreadable')
    return JSON.stringify({ problem, activation: why, asks: await lanAsks(page), console: seen.slice(-8) })
  }, { timeout: 20000 }).toBe('none')
}

/** The printer's tile says "Connected on your network, without encryption"; when it does not, the failure says what the page was on. */
async function expectBadge (page: Page, seen: string[]) {
  await page.getByTestId('view-list').click()
  await expect.poll(async () => {
    const text = await page.locator('.tile').filter({ hasText: /Boxwood/i }).first().innerText().catch(() => '')
    if (text.includes('Connected on your network, without encryption')) return 'badge'
    const state = await page.evaluate(async () => {
      const { default: store } = await import(/* @vite-ignore */ ['', 'src', 'store', 'index.ts'].join('/'))
      const st = store.state as any
      return {
        apiUrl: st.config.apiUrl,
        socket: { open: st.socket.open, ready: st.socket.ready, apiConnected: st.socket.apiConnected, connecting: st.socket.connecting },
        instances: (st.config.instances ?? []).map((i: any) => [i.apiUrl, i.endpointId, i.active]),
        direct: (await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'direct-address-state.ts'].join('/'))).directAddressState.host
      }
    }).catch((e: Error) => ({ unreadable: e.message }))
    return JSON.stringify({ text, state, asks: (await lanAsks(page)).length, events: seen.filter(l => /^(ws|pageerror)/.test(l)).slice(-12) })
  }, { timeout: 20000 }).toBe('badge')
}

/** What the person is left with when no way in place worked: Bluetooth where the browser has it, and another try. */
async function expectFallbackButtons (page: Page) {
  await expect(page.getByTestId('route-choice-retry')).toHaveText('Try again')
  await expect(page.getByTestId('route-choice-bluetooth')).toHaveText('Connect over Bluetooth')
  await expect(page).toHaveURL(`${HOSTED}/?view=list`)
}

test.describe('Connect locally by address when the secure name is blocked', () => {
  test('Chrome with Local Network Access: its page says why, explains the browser question, and connects by address after "Connect anyway" (KAN-13413)', async ({ page, context, account }) => {
    const seen = consoleOf(page)
    let release!: () => void
    const access = await start(page, account, 'supported', ['10.42.0.1', IP], { id: ROUTE_PRINTER.id, gate: new Promise<void>(resolve => { release = resolve }) })
    await connectLocally(page)
    if (access === 'native') {
      release()
      return expectBoxwoodFallback(page, 'local')
    }
    // The browser's question is open: the person is told what it is for before the request that causes it.
    await expect(page.getByTestId('printer-opening-plain-asking')).toContainText(PREPROMPT, { timeout: 30_000 })
    await expect(page.getByTestId('printer-opening-anyway')).toHaveCount(0)
    release()
    await page.evaluate(() => (window as any).__lanGrant())
    await expect(page.getByTestId('printer-opening-insecure')).toContainText('opened securely over this network')
    await expectOnlyWho(page)
    await page.getByTestId('printer-opening-anyway').click()
    await expectConnected(page, seen)
    await expect(page).toHaveURL(new RegExp(`^${HOSTED}/boxwood-367a`))
    await goToAllPrinters(page)
    await expect(page.getByRole('heading', { name: 'All printers', exact: true })).toBeVisible()
    await expectBadge(page, seen)
    // In place on this page, declared local, over the printer's address and never its hotspot; no tab opened.
    const asks = await lanAsks(page)
    expect(asks).toContainEqual({ method: 'GET', url: `http://${IP}/server/muon/identity`, space: 'local' })
    expect(asks.map(a => a.url).filter(u => u.includes('10.42.0.1'))).toEqual([])
    expect(asks.some(a => a.url.startsWith(`ws://${IP}/websocket`))).toBe(true)
    expect(context.pages()).toHaveLength(1)
  })

  test('Auto, the name blocked and Muon3D there: Muon3D carries it, and the plain address is never asked (KAN-12442)', async ({ page, account }) => {
    await start(page, account, 'granted', [IP], { id: ROUTE_PRINTER.id })
    await page.getByRole('link', { name: `Open ${ROUTE_PRINTER.name}`, exact: true }).first().click()
    // This page's relay never finishes opening, so what is said is which route was taken.
    await expect(page.getByTestId('route-notice')).toContainText(`Opened ${ROUTE_PRINTER.name} over the cloud`)
    expect((await lanAsks(page)).filter(a => a.url.includes(IP))).toEqual([])
  })

  for (const [muon3d, how] of [['fails', 'out of reach'], ['hangs', 'not answering']] as const) {
    test(`already allowed, Auto, the name blocked and Muon3D ${how}: a click on the printer leads to its page, and "Connect anyway" connects by address, last`, async ({ page, account }) => {
      const seen = consoleOf(page)
      const access = await start(page, account, 'granted', [IP], { id: ROUTE_PRINTER.id }, muon3d)
      await page.getByRole('link', { name: `Open ${ROUTE_PRINTER.name}`, exact: true }).first().click()
      if (access === 'native') return expectBoxwoodFallback(page, 'auto')
      // Muon3D has fifteen seconds before the page asks; it is asked for all that time.
      await expect(page.getByTestId('printer-opening-anyway')).toBeVisible({ timeout: 25_000 })
      await expect(page.getByTestId('printer-opening-still')).toBeVisible()
      await expectOnlyWho(page)
      await page.getByTestId('printer-opening-anyway').click()
      await expect.poll(async () => (await lanAsks(page)).some(a => a.url.startsWith(`ws://${IP}/websocket`))).toBe(true)
      await expectConnected(page, seen)
      await goToAllPrinters(page)
      await expect(page.getByRole('heading', { name: 'All printers', exact: true })).toBeVisible()
      await expectBadge(page, seen)
    })
  }

  test('another printer answers at that address: it is never shown as this one, and its page says so without offering it', async ({ page, account }) => {
    const access = await start(page, account, 'granted', [IP], { id: 'cd34'.repeat(16) })
    await connectLocally(page)
    if (access === 'native') return expectBoxwoodFallback(page, 'local')
    await expect(page.getByTestId('printer-opening-insecure')).toBeVisible({ timeout: 30_000 })
    await expect(page.getByTestId('printer-opening-plain-said')).toContainText('another printer', { ignoreCase: true })
    await expect(page.getByTestId('printer-opening-anyway')).toHaveCount(0)
    await expectOnlyWho(page)
    await goToAllPrinters(page)
    await page.getByTestId('view-list').click()
    await expect(page.locator('.tile').filter({ hasText: /Boxwood/i })).not.toContainText('without encryption')
  })

  test('a browser without Local Network Access: Bluetooth is the first button, another try is offered; nothing is dialled', async ({ page, context, account }) => {
    const access = await start(page, account, 'unsupported', [IP])
    await connectLocally(page)
    if (access === 'native') return expectBoxwoodFallback(page, 'local')
    await expect(page.getByTestId('route-problem-line')).toContainText('DNS rebinding protection')
    await expect(page.getByTestId('route-problem-detail')).toContainText("allow muonlan.net in the router's DNS rebind exceptions")
    await expectFallbackButtons(page)
    // Bluetooth first where the browser has it, the secure way that needs no network; then another try (KAN-13413, KAN-14059).
    const buttons = page.getByTestId('route-problem').locator('button')
    await expect(buttons.nth(0)).toHaveAttribute('data-tid', 'route-choice-bluetooth')
    await expect(buttons.nth(1)).toHaveAttribute('data-tid', 'route-choice-retry')
    expect(await lanAsks(page)).toEqual([])
    expect(context.pages()).toHaveLength(1)
  })

  test('the person refused the browser question: the permission line, another try and Bluetooth; nothing is dialled', async ({ page, account }) => {
    const access = await start(page, account, 'denied', [IP])
    await connectLocally(page)
    if (access === 'native') return expectBoxwoodFallback(page, 'local')
    await expect(page.getByTestId('route-problem-line')).toHaveText(`Your browser is set to keep control.e2e.test away from devices on your network, so it can't reach ${ROUTE_PRINTER.name}.`)
    await expect(page.getByTestId('route-problem-detail')).toContainText('Allow "Local network access" for control.e2e.test')
    await expect(page.getByTestId('route-choice-plain')).toHaveCount(0)
    await expectFallbackButtons(page)
    expect((await lanAsks(page)).filter(a => a.url.includes(IP))).toEqual([])
  })

  test('an address that is not private is never tried', async ({ page, account }) => {
    const access = await start(page, account, 'granted', ['8.8.8.8', '203.0.113.9', '10.42.0.1'])
    await connectLocally(page)
    if (access === 'native') return expectBoxwoodFallback(page, 'local')
    // Its own .local name is still a way in, so the list asks before that one is used.
    await expect(page.getByTestId('route-problem-line')).toContainText('There is no secure connection to')
    await expect(page.getByTestId('route-choice-retry')).toBeVisible()
    expect(await lanAsks(page)).toEqual([])
  })
})

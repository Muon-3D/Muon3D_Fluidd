/**
 * A printer neither saved nor on the account, opened by its address: a reload of one opened from the list of this
 * network, or a link to it. It used to say "No printer called" for ever. The page is the hosted one; the printer the mock.
 */
import type { Locator, Page } from '@playwright/test'
import NodeSocket from 'ws'
import { test, expect } from '../fixtures'
import { CONSOLE } from '../fakes/console'
import { answersStop, expectOnlyWho, expectStopSent, idle, lna } from '../fakes/lna'
import { MOCK_PORT, VITE_ORIGIN, VITE_PORT } from '../ports'
import { PRESETS, usePrinter } from './printer'
import { headerStop, pressStop, stopOnTop } from './stop-press'

test.use({ serviceWorkers: 'block' })

const HOSTED = 'https://control.e2e.test'
const SECURE = 'abcdefghijklmnopqrst.muonlan.net'
const IP = '192.168.1.20'
const SLUG = 'boxwood-367a'
const ID = '3fa9c0de'.repeat(8)
const NAME = 'Boxwood 367a'

async function behind (page: Page, origin: string, socket: RegExp, order?: string[]) {
  await page.route(`${origin}/**`, async route => {
    const url = new URL(route.request().url())
    try {
      const response = await route.fetch({ url: `http://localhost:${MOCK_PORT}${url.pathname}${url.search}` })
      await route.fulfill({ response, headers: { ...response.headers(), 'access-control-allow-origin': '*' } })
    } catch {
      await route.abort().catch(() => {})
    }
  })
  await page.routeWebSocket(socket, ws => {
    order?.push('socket')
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

/** An unlinked printer at its address, saying it is the one saved. */
async function atItsAddress (page: Page) {
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await lna(page, 'granted', IP)
  await page.route(`http://localhost:${MOCK_PORT}/server/muon/identity`, route => route.fulfill({
    json: { name: NAME, display: NAME, endpoint_id: ID, derived_name: 'boxwood', suffix: '367a' },
    headers: { 'access-control-allow-origin': '*' }
  }))
}

const row = (over: Record<string, unknown> = {}) =>
  ({ printer_id: ID, name: NAME, model: 'M1', linked: false, local_addrs: [IP], secure_name: SECURE, ...over })

interface List { rows: unknown[], status: number, delay: number, held?: Promise<void> }

/** The hosted page, and the service's list of this network as `list` says at the moment it is asked. */
async function hosted (page: Page, list: List) {
  await page.route(`${HOSTED}/**`, async route => {
    const url = new URL(route.request().url())
    // Only the local Vite stand-in should see this forwarded Host, including in Firefox.
    const host = 'localhost:' + VITE_PORT
    const response = await route.fetch({ url: VITE_ORIGIN + url.pathname + url.search, headers: { ...route.request().headers(), host }, maxRetries: 3 })
    if (url.pathname !== '/config.json') return route.fulfill({ response })
    const config = await response.json()
    config.blacklist = [...(config.blacklist ?? []), url.hostname, 'localhost', '127.0.0.1']
    config.endpoints = []
    return route.fulfill({ response, json: config })
  })
  await page.route(`${CONSOLE}/v1/links/nearby`, async route => {
    await list.held
    await new Promise(resolve => setTimeout(resolve, list.delay))
    await route.fulfill({
      status: list.status,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key' },
      body: JSON.stringify(list.status === 200 ? { printers: list.rows } : { error: 'down' })
    }).catch(() => {})
  })
}

/** The printer behind its certificate: every request and its socket go to the mock. Returns what was asked of the name. */
async function certificate (page: Page, order?: string[]) {
  const asked: string[] = []
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await behind(page, `https://${SECURE}`, new RegExp(`^wss://${SECURE}/websocket`), order)
  await page.route(`https://${SECURE}/server/muon/identity`, route => route.fulfill({
    json: { name: NAME, display: NAME, endpoint_id: ID, derived_name: 'boxwood', suffix: '367a' },
    headers: { 'access-control-allow-origin': '*' }
  }))
  page.on('request', request => { if (request.url().startsWith(`https://${SECURE}/`)) asked.push(request.url()) })
  return asked
}

const temperature = (page: Page) => page.getByText(/\d+\.\d\s*°/).first()
const dead = (page: Page) => page.getByText(`No printer called ${SLUG} here`)
const savedPrinters = (page: Page) => page.evaluate(() => localStorage.appInstances ?? '')

for (const signedIn of [true, false]) {
  test.describe(signedIn ? 'signed in' : 'signed out', () => {
    test.use({ signedIn })

    test('its page opens it from the list of this network, and again after a reload, without saving it', async ({ page, account }) => {
      account.printers = []
      await certificate(page)
      await hosted(page, { rows: [row()], status: 200, delay: 0 })
      await page.goto(`${HOSTED}/${SLUG}`)
      await expect(temperature(page)).toBeVisible({ timeout: 30_000 })
      await page.reload()
      await expect(temperature(page)).toBeVisible({ timeout: 30_000 })
      expect(await savedPrinters(page)).not.toContain(SECURE)
    })
  })
}

test.describe('the list of this network', () => {
  test.use({ signedIn: true })

  test('slow by 3 s: the page says it is looking, never that there is no such printer', async ({ page, account }) => {
    account.printers = []
    await certificate(page)
    // The list answers 3 s after the page is up and saying that it looks, however long the page took to load.
    let answer = () => {}
    await hosted(page, { rows: [row()], status: 200, delay: 0, held: new Promise<void>(resolve => { answer = resolve }) })
    await page.goto(`${HOSTED}/${SLUG}`)
    await expect(page.getByText(`Looking for ${SLUG} on this network`)).toBeVisible({ timeout: 30_000 })
    await page.waitForTimeout(3000)
    await expect(dead(page)).toHaveCount(0)
    // KAN-15082: the loading page has no header stop. The printer page has it as soon as it opens.
    await expect(page.getByTestId('header-stop')).toHaveCount(0)
    answer()
    await expect(temperature(page)).toBeVisible({ timeout: 30_000 })
    await expect(headerStop(page)).toBeVisible()
  })

  test('fails: the old page, which goes away by itself when the list names it later', async ({ page, account }) => {
    account.printers = []
    await certificate(page)
    const list = { rows: [row()], status: 500, delay: 0 }
    await hosted(page, list)
    await page.goto(`${HOSTED}/${SLUG}`)
    await expect(dead(page)).toBeVisible({ timeout: 20_000 })
    list.status = 200
    await expect(temperature(page)).toBeVisible({ timeout: 30_000 })
    await expect(dead(page)).toHaveCount(0)
  })

  test('two printers under one name: nothing opens by itself, the person chooses', async ({ page, account }) => {
    account.printers = []
    const asked = await certificate(page)
    const other = row({ printer_id: 'cd34'.repeat(16), local_addrs: ['192.168.1.21'], secure_name: null })
    await hosted(page, { rows: [row(), other], status: 200, delay: 0 })
    await page.goto(`${HOSTED}/${SLUG}`)
    await expect(page.getByTestId('printer-opening-choice')).toHaveCount(2, { timeout: 20_000 })
    expect(asked).toEqual([])
    await page.getByTestId('printer-opening-choice').filter({ hasText: IP }).click()
    await expect(temperature(page)).toBeVisible({ timeout: 30_000 })
  })

  test('a locked printer says it is locked, and nothing of it is asked', async ({ page, account }) => {
    account.printers = []
    const asked = await certificate(page)
    await hosted(page, { rows: [row({ access: 'locked' })], status: 200, delay: 0 })
    await page.goto(`${HOSTED}/${SLUG}`)
    await expect(page.getByText(`${NAME} is locked`)).toBeVisible({ timeout: 20_000 })
    expect(asked).toEqual([])
  })

  test('a printer with no certificate: its address only when the button is pressed', async ({ page, account, browserName }) => {
    test.skip(browserName !== 'chromium', 'Only Chromium has a plain address from https')
    account.printers = []
    await atItsAddress(page)
    await hosted(page, { rows: [row({ secure_name: null })], status: 200, delay: 0 })
    await page.goto(`${HOSTED}/${SLUG}`)
    const button = page.getByRole('button', { name: 'Connect anyway' })
    await expect(button).toBeVisible({ timeout: 20_000 })
    await expect(page.getByTestId('printer-opening-reason')).toContainText('has no certificate for a secure connection')
    await expectOnlyWho(page)
    await button.click()
    await expect(temperature(page)).toBeVisible({ timeout: 30_000 })
  })

  test('not open in this browser: the page that asks has the emergency stop, and a press reaches the printer and leaves the question as it is (KAN-13413)', async ({ page, account, browserName }) => {
    test.skip(browserName !== 'chromium', 'Only Chromium has a plain address from https')
    account.printers = []
    await atItsAddress(page)
    const arrived = await answersStop(page)
    await hosted(page, { rows: [row({ secure_name: null })], status: 200, delay: 0 })
    await page.goto(`${HOSTED}/${SLUG}`)
    await expect(page.getByTestId('printer-opening-stop-goes')).toHaveText('The emergency stop works either way.', { timeout: 20_000 })
    await expect(headerStop(page)).toBeVisible()
    expect(await stopOnTop(page)).toBe(true)
    await pressStop(page)
    // Sent, and taken there; then the words for confirmed.
    await expectStopSent(page, arrived, IP)
    await expect(page.getByTestId('stop-notice')).toContainText(/Boxwood( 367a)? stopped\./)
    await expect(page.getByTestId('printer-opening-anyway')).toBeVisible()
    await expectOnlyWho(page, { stop: true })
    expect(await page.evaluate(() => sessionStorage.getItem('muon.plainChoice') ?? '{}')).toBe('{}')
  })

  test('not open in this browser: a printer that answers the stop with an error got it, and is never said to have stopped (KAN-13413)', async ({ page, account, browserName }) => {
    test.skip(browserName !== 'chromium', 'Only Chromium has a plain address from https')
    account.printers = []
    await atItsAddress(page)
    const arrived = await answersStop(page, 500)
    await hosted(page, { rows: [row({ secure_name: null })], status: 200, delay: 0 })
    await page.goto(`${HOSTED}/${SLUG}`)
    await expect(page.getByTestId('printer-opening-anyway')).toBeVisible({ timeout: 20_000 })
    await pressStop(page)
    await expectStopSent(page, arrived, IP)
    // While it still tries, and once it has given up: "stopped" is said at neither.
    const notice = page.getByTestId('stop-notice')
    await expect(notice).toContainText('not confirmed yet')
    await expect(notice).not.toContainText(/stopped/i)
    await expect(notice).toContainText("'s stop is not confirmed.", { timeout: 10_000 })
    await expect(notice).toContainText('It will not be sent later.')
    await expect(notice).not.toContainText(/stopped/i)
    await expect(page.getByTestId('printer-opening-anyway')).toBeVisible()
    await expectOnlyWho(page, { stop: true })
  })

  test("not open in this browser: the emergency stop in its card's menu reaches it, with nothing opened (KAN-13413)", async ({ page, account, browserName }) => {
    test.skip(browserName !== 'chromium', 'Only Chromium has a plain address from https')
    account.printers = []
    await atItsAddress(page)
    const arrived = await answersStop(page)
    await hosted(page, { rows: [row({ secure_name: null })], status: 200, delay: 0 })
    await page.goto(`${HOSTED}/?view=list`)
    await page.getByRole('button', { name: /^Options for Boxwood/ }).first().click({ timeout: 30_000 })
    await page.locator('.menuable__content__active [data-action="estop"]').click()
    // Sent, and taken there; then the words for confirmed.
    await expectStopSent(page, arrived, IP)
    await expect(page.getByTestId('stop-notice')).toContainText(/Boxwood( 367a)? stopped\./)
    await expectOnlyWho(page, { stop: true })
    expect(new URL(page.url()).pathname).toBe('/')
  })
})

test.describe('a browser with no way to the printer (KAN-14730)', () => {
  test.use({ signedIn: false })

  const NONE = /This browser can't reach Boxwood( 367a)?\. To stop it, use the stop on its own screen if it shows one, or switch it off at the power\./
  // While this network's list is still on its way (KAN-15010).
  const MAYBE = /This browser may not reach Boxwood( 367a)?\. To stop it, use the stop on its own screen if it shows one, or switch it off at the power\./

  test('its page says so beside the stop, and a press says at once that it did not reach', async ({ page, account }) => {
    account.printers = []
    // As Safari and Firefox are to this page: no local network access.
    await lna(page, 'unsupported', IP)
    await hosted(page, { rows: [row({ secure_name: null })], status: 200, delay: 0 })
    await page.goto(`${HOSTED}/${SLUG}`)
    const line = page.getByTestId('stop-no-way')
    await expect(line).toHaveText(NONE, { timeout: 30_000 })
    await expect(headerStop(page)).toBeVisible()
    await pressStop(page)
    const notice = page.getByTestId('stop-notice')
    await expect(notice).toContainText(/The stop did NOT reach Boxwood( 367a)?\./, { timeout: 1500 })
    await expect(notice).toContainText("Use the stop on the printer's screen if it shows one, or switch it off at the power.")
    await expect(notice).toContainText('Still trying.')
    await expect(line).toHaveCount(0)
    await expect(notice).not.toContainText(/stopped/i)
  })

  /** The printer saved in this browser, at its plain address, before the page is loaded. */
  const savedHere = (page: Page, name: string) => page.addInitScript(([name, id, ip]) => {
    localStorage.setItem('appInstances', JSON.stringify([{ name, apiUrl: `http://${ip}`, socketUrl: `ws://${ip}/websocket`, active: true, endpointId: id, mdnsHost: 'muon-boxwood-367a.local' }]))
  }, [name, ID, IP])

  // As the browser would be to the page where it has, or has not, access to the local network.
  const reachable = (page: Page, yes: boolean) => page.evaluate(yes => {
    if (yes) Object.defineProperty(Request.prototype, 'targetAddressSpace', { value: '', configurable: true })
    else delete (Request.prototype as any).targetAddressSpace
  }, yes)

  for (const view of ['cards', 'list']) {
    test(`${view}: while a menu is open no row moves, whether a way appears or is lost`, async ({ page, account }) => {
      account.printers = []
      await lna(page, 'unsupported', IP)
      await hosted(page, { rows: [row({ secure_name: null })], status: 200, delay: 0 })
      // Entries below the stop, in both views, only for a saved printer: a card that isn't saved has its buttons on itself.
      await savedHere(page, NAME)
      await page.goto(`${HOSTED}/?view=${view}`)
      const opener = page.getByRole('button', { name: /^(More actions for|Options for) Boxwood/ }).first()
      const menu = page.locator('.menuable__content__active')
      const line = menu.getByTestId('stop-no-way')
      const rows = () => menu.locator('[data-action]').evaluateAll(all => all.map(el => {
        const box = el.getBoundingClientRect()
        return [el.getAttribute('data-action'), box.x, box.y, box.width, box.height]
      }))

      await opener.click({ timeout: 30_000 })
      await expect(line).toBeVisible()
      await page.waitForTimeout(700)
      const before = await rows()
      expect(before.length).toBeGreaterThan(1)
      await reachable(page, true)
      await expect(line).toHaveCount(0)
      expect(await rows()).toEqual(before)
      await reachable(page, false)
      await expect(line).toBeVisible()
      expect(await rows()).toEqual(before)

      // Opened while there is a way: the last one lost shows nothing until the next opening.
      await page.keyboard.press('Escape')
      await expect(menu).toHaveCount(0)
      await reachable(page, true)
      await opener.click()
      await page.waitForTimeout(700)
      const open = await rows()
      await reachable(page, false)
      await page.waitForTimeout(1500)
      await expect(line).toHaveCount(0)
      expect(await rows()).toEqual(open)
    })
  }

  /** A saved name longer than a narrow screen; the screen shows it without its serial (KAN-14605). */
  const LONG = 'Boxwood by the far window of the long workshop'

  const WORDS = `This browser can't reach ${LONG}. To stop it, use the stop on its own screen if it shows one, or switch it off at the power.`

  async function keepsItsPlace (stopButton: Locator, line: Locator) {
    // In the first frame of an opening menu it has no size yet: measured once it stands still.
    let last = ''
    await expect.poll(async () => { const now = JSON.stringify(await stopButton.boundingBox()); const still = now !== 'null' && now === last; last = now; return still }).toBe(true)
    const stop = (await stopButton.boundingBox())!
    const under = (await line.boundingBox())!
    expect(stop.height).toBeGreaterThanOrEqual(44)
    expect(stop.x).toBeGreaterThanOrEqual(0)
    expect(stop.x + stop.width).toBeLessThanOrEqual(320)
    expect(under.y).toBeGreaterThanOrEqual(stop.y + stop.height)
    expect(under.x).toBeGreaterThanOrEqual(0)
    expect(under.x + under.width).toBeLessThanOrEqual(320)
    // More than one line of text.
    expect(under.height).toBeGreaterThan(40)
  }

  for (const where of ["its card's menu", 'its row\'s menu in the list']) {
    test(`on a narrow screen with a long name, on ${where}: the stop keeps its place and size, and the line wraps below it`, async ({ page, account }) => {
      account.printers = []
      await lna(page, 'unsupported', IP)
      await hosted(page, { rows: [row({ secure_name: null })], status: 200, delay: 0 })
      await savedHere(page, `${LONG} · 367a`)
      await page.setViewportSize({ width: 320, height: 700 })
      const menu = page.locator('.menuable__content__active')
      await page.goto(`${HOSTED}/?view=${where === "its card's menu" ? 'cards' : 'list'}`)
      await page.getByRole('button', { name: /^(More actions for|Options for) Boxwood/ }).first().click({ timeout: 30_000 })
      const line = menu.getByTestId('stop-no-way')
      await expect(line).toHaveText(WORDS, { timeout: 30_000 })
      await keepsItsPlace(menu.locator('[data-action="estop"]'), line)
    })
  }

  test('on a narrow screen with a long name, on its page reached from Home: the line is beside the stop, which keeps its place and size', async ({ page, account }) => {
    account.printers = []
    await lna(page, 'unsupported', IP)
    await hosted(page, { rows: [row({ secure_name: null })], status: 200, delay: 0 })
    await savedHere(page, `${LONG} · 367a`)
    await page.setViewportSize({ width: 320, height: 700 })
    await page.goto(`${HOSTED}/?view=cards`)
    const menu = page.locator('.menuable__content__active')
    await page.getByRole('button', { name: /^(More actions for|Options for) Boxwood/ }).first().click({ timeout: 30_000 })
    // The line in the menu says that the list of this network has been read.
    await expect(menu.getByTestId('stop-no-way')).toHaveText(WORDS, { timeout: 30_000 })
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
    // To the printer's page by the search, with nothing loaded anew.
    await page.keyboard.press('Control+k')
    await page.getByTestId('command-bar').locator('input').fill('boxwood')
    await page.getByTestId(`command-printer-${SLUG}`).click()
    await expect(page.getByTestId('printer-opening')).toBeVisible()
    expect(new URL(page.url()).pathname).toBe(`/${SLUG}`)
    const line = page.getByTestId('stop-no-way')
    await expect(line).toHaveText(WORDS, { timeout: 30_000 })
    await keepsItsPlace(headerStop(page), line)
  })

  // A saved link on a cold tab has nobody else to start the nearby read.
  test('KAN-14760: signed out, the unlinked printer proves its identity before the first secure socket', async ({ page, account }) => {
    account.printers = []
    await savedHere(page, NAME)
    const order: string[] = []
    await certificate(page, order)
    await page.route(`https://${SECURE}/server/muon/identity`, async route => {
      order.push('identity')
      await route.fallback()
    })
    const plain: string[] = []
    await page.routeWebSocket(/^ws:\/\//, socket => { plain.push(socket.url()); return socket.close() })
    await hosted(page, { rows: [row({ access: 'open' })], status: 200, delay: 0 })
    await page.goto(`${HOSTED}/${SLUG}`)
    await expect(temperature(page)).toBeVisible()
    expect(order[0]).toBe('identity')
    expect(order).toContain('socket')
    expect(plain).toEqual([])
  })

  // A router may leave the name hanging. The next step must appear while that request is still open.
  test('KAN-14760: a hidden secure name leaves instructions without waiting for a timeout', async ({ page, account }) => {
    account.printers = []
    await lna(page, 'unsupported', IP)
    await savedHere(page, NAME)
    await hosted(page, { rows: [row({ access: 'open' })], status: 200, delay: 0 })
    let release!: () => void
    const held = new Promise<void>(resolve => { release = resolve })
    await page.route(`https://${SECURE}/**`, async route => { await held; await route.abort().catch(() => {}) })
    try {
      const attempted = page.waitForRequest(r => r.url().startsWith('https://' + SECURE + '/'))
      await page.goto(`${HOSTED}/${SLUG}`)
      await attempted
      await expect(page.getByTestId('printer-opening')).toContainText(/secure name.*same network/, { timeout: 4500 })
      await expect(headerStop(page)).toBeVisible()
      await expectOnlyWho(page)
    } finally {
      release()
    }
  })

  // A namesake behind the certificate cannot inherit the saved identity.
  test('KAN-14760: a mismatched secure identity on a saved link gets no socket', async ({ page, account }) => {
    account.printers = []
    await lna(page, 'unsupported', IP)
    await savedHere(page, NAME)
    await hosted(page, { rows: [row({ access: 'open' })], status: 200, delay: 0 })
    await certificate(page)
    const sockets: string[] = []
    await page.routeWebSocket(`wss://${SECURE}/**`, socket => { sockets.push(socket.url()); return socket.close() })
    await page.route(`https://${SECURE}/server/muon/identity`, route => route.fulfill({
      json: { endpoint_id: 'cd'.repeat(32), display: NAME }, headers: { 'access-control-allow-origin': '*' }
    }))
    const reply = page.waitForResponse(r => r.url() === `https://${SECURE}/server/muon/identity`)
    await page.goto(`${HOSTED}/${SLUG}`)
    await reply
    await expect(page.getByTestId('printer-opening')).toContainText(/different printer/i)
    expect(sockets).toEqual([])
    expect(await savedPrinters(page)).toContain(ID)
    await expectOnlyWho(page)
  })

  // The list must start once the loader is gone, even when no other page ran first.
  test('KAN-14760: a fresh saved page reads once after paint and explains an empty list', async ({ page, account }) => {
    account.printers = []
    await lna(page, 'unsupported', IP)
    await savedHere(page, NAME)
    await hosted(page, { rows: [], status: 200, delay: 0 })
    await page.addInitScript(() => {
      const original = window.fetch
      window.fetch = function (input, init) {
        const url = input instanceof Request ? input.url : String(input)
        if (url.includes('/v1/links/nearby')) performance.mark('nearby-read', { detail: !!document.getElementById('muon-loader') })
        return original.call(window, input, init)
      }
    })
    await page.goto(`${HOSTED}/${SLUG}`)
    await expect(page.getByTestId('printer-opening')).toContainText(/doesn't see Boxwood.*on the same network/, { timeout: 30_000 })
    await expect(page.getByTestId('stop-no-way')).toHaveText(NONE)
    await expect(headerStop(page)).toBeVisible()
    await expect(page.getByTestId('printer-opening-anyway')).toHaveCount(0)
    const timings = await page.evaluate(() => ({
      paint: performance.getEntriesByName('first-contentful-paint')[0]?.startTime,
      reads: performance.getEntriesByName('nearby-read').map(m => ({ ms: m.startTime, loader: (m as PerformanceMark).detail }))
    }))
    console.log('Saved page paint and nearby read (ms)', timings)
    expect(timings.reads).toHaveLength(1)
    expect(timings.reads[0].loader).toBe(false)
    if (timings.paint !== undefined) expect(timings.reads[0].ms).toBeGreaterThanOrEqual(timings.paint)
    await expectOnlyWho(page)
  })

  // An unavailable service is not evidence that the printer is absent.
  test('KAN-14760: a service error on a saved page leaves reachability unknown', async ({ page, account }) => {
    account.printers = []
    await lna(page, 'unsupported', IP)
    await savedHere(page, NAME)
    await hosted(page, { rows: [], status: 503, delay: 0 })
    await page.goto(`${HOSTED}/${SLUG}`)
    await expect(page.getByTestId('printer-opening')).toContainText("can't reach Muon3D", { timeout: 30_000 })
    await expect(headerStop(page)).toBeVisible()
    await expect(page.getByTestId('stop-no-way')).toHaveCount(0)
    await expectOnlyWho(page)
  })

  // A late reply must still bring the waiting page to live readings.
  test('KAN-14760: a saved page takes the secure name when the list answers after the wait', async ({ page, account }) => {
    account.printers = []
    await lna(page, 'unsupported', IP)
    const asked = await certificate(page)
    await savedHere(page, NAME)
    let release!: () => void
    const held = new Promise<void>(resolve => { release = resolve })
    await hosted(page, { rows: [row()], status: 200, delay: 0, held })
    try {
      await page.goto(`${HOSTED}/${SLUG}`)
      await expect(page.getByTestId('printer-opening')).toContainText("hasn't answered yet", { timeout: 30_000 })
      expect(asked).toEqual([])
      // With no local network access no plain address can be reached from this page: the line stands without the list, as "may not"
      // while the list is on its way (KAN-15010).
      await expect(page.getByTestId('stop-no-way')).toHaveText(MAYBE)
    } finally {
      release()
    }
    await expect(temperature(page)).toBeVisible({ timeout: 30_000 })
    expect(asked.length).toBeGreaterThan(0)
    await expectOnlyWho(page)
  })

  // A card opens its own page with or without browser support for a local address.
  for (const mode of ['unsupported', 'granted'] as const) {
    test(`KAN-14760: pressing a saved card opens its page with local access ${mode}`, async ({ page, account, browserName }) => {
      test.skip(mode === 'granted' && browserName !== 'chromium', 'Only Chromium has a plain address from https')
      account.printers = []
      if (mode === 'granted') await atItsAddress(page)
      else await lna(page, mode, IP)
      await savedHere(page, NAME)
      await hosted(page, { rows: [row({ secure_name: null })], status: 200, delay: 0 })
      await page.goto(`${HOSTED}/?view=cards`)
      await page.getByRole('link', { name: /^Open Boxwood/ }).first().click({ timeout: 30_000 })
      await expect(page).toHaveURL(new RegExp(`/${SLUG}$`))
      await expect(headerStop(page)).toBeVisible()
      if (mode === 'unsupported') {
        await expect(page.getByTestId('printer-opening')).toContainText('no certificate for a secure connection')
        await expect(page.getByTestId('printer-opening-link')).toBeVisible()
        await expect(page.getByTestId('stop-no-way')).toHaveText(NONE)
        await expect(page.getByTestId('printer-opening-anyway')).toHaveCount(0)
      } else {
        await expect(page.getByTestId('printer-opening-anyway')).toBeVisible()
        await expect(page.getByTestId('stop-no-way')).toHaveCount(0)
      }
      // The test came by the list, which reads the state of a printer it can reach, and changes nothing.
      await expectOnlyWho(page, { status: mode === 'granted' })
    })
  }

  test('its page opened directly, the list of this network not read: with no local network access the line says so at once, and a press still sends the stop', async ({ page, account, browserName }) => {
    test.skip(browserName !== 'chromium', 'Only Chromium has a plain address from https')
    account.printers = []
    await lna(page, 'unsupported', IP)
    await page.route(`http://localhost:${MOCK_PORT}/server/muon/identity`, route => route.fulfill({
      json: { name: NAME, display: NAME, endpoint_id: ID, derived_name: 'boxwood', suffix: '367a' },
      headers: { 'access-control-allow-origin': '*' }
    }))
    const arrived = await answersStop(page)
    let release!: () => void
    const held = new Promise<void>(resolve => { release = resolve })
    await hosted(page, { rows: [row({ secure_name: null })], status: 200, delay: 0, held })
    await savedHere(page, NAME)
    const listAsked: string[] = []
    const replies: number[] = []
    page.on('response', response => { if (response.url().startsWith(`${CONSOLE}/v1/links/nearby`)) replies.push(response.status()) })
    page.on('request', request => { if (request.url().startsWith(`${CONSOLE}/v1/links/nearby`)) listAsked.push(request.url()) })
    try {
      await page.goto(`${HOSTED}/${SLUG}`)
      // The page has said why it did not open the printer, and the line would have been looked at again.
      await expect(page.getByTestId('printer-opening')).toContainText("its secure connection hasn't answered yet", { timeout: 30_000 })
      await page.waitForTimeout(2000)
      expect(listAsked).toEqual([`${CONSOLE}/v1/links/nearby`])
      expect(replies).toEqual([])
      // No local network access: the line stands without the list, as "may not" while it is on its way (KAN-15010). The press is as before.
      await expect(page.getByTestId('stop-no-way')).toHaveText(MAYBE)
      await expect(headerStop(page)).toBeVisible()
      await pressStop(page)
      await expectStopSent(page, arrived, IP)
      expect(replies).toEqual([])
    } finally {
      release()
    }
  })
  // In every browser: the same page, where nothing at all gets out. The press must be answered in words, never "stopped".
  test('KAN-14760: its page opened directly and nothing can leave: a press never says Stopped, and says what to do', async ({ page, account }) => {
    account.printers = []
    await lna(page, 'unsupported', IP)
    let release!: () => void
    const held = new Promise<void>(resolve => { release = resolve })
    await hosted(page, { rows: [row({ secure_name: null })], status: 200, delay: 0, held })
    await savedHere(page, NAME)
    await page.routeWebSocket(new RegExp(`^wss?://(${IP.replace(/\./g, '\\.')}|${SECURE.replace(/\./g, '\\.')})[:/]`), socket => socket.close())
    try {
      await page.goto(`${HOSTED}/${SLUG}`)
      await expect(headerStop(page)).toBeVisible({ timeout: 30_000 })
      await expect(page.getByTestId('printer-opening')).toContainText("its secure connection hasn't answered yet", { timeout: 30_000 })
      // From here only the page's own files are served: nothing reaches a printer or the service.
      await page.route(url => !url.href.startsWith(HOSTED), route => route.abort())
      await pressStop(page)
      const notice = page.getByTestId('stop-notice')
      // After 2 s: on its way, and what to do already.
      await expect(notice).toContainText(/(nothing sent yet|not confirmed yet)\. Still trying\./i, { timeout: 4000 })
      await expect(notice).toContainText("Use the stop on the printer's screen if it shows one, or switch it off at the power.")
      await expect(notice).not.toContainText(/stopped/i)
      // After 6 s: given up, in words. Where the browser cannot tell whether anything left, it is "not confirmed".
      await expect(notice).toContainText(/(The stop did NOT reach Boxwood( 367a)?|Boxwood( 367a)?'s stop is not confirmed)\. Use the stop on the printer's screen if it shows one, or switch it off at the power\./, { timeout: 12_000 })
      await expect(notice).toContainText('Control has given up on this stop. It will not be sent later.')
      await expect(notice).not.toContainText(/stopped/i)
    } finally {
      release()
    }
  })
})

// KAN-14831: hold the real route across the first paint. Measure help separately from the eventual open.
test.describe('KAN-14831 public connection only', () => {
  test.use({ signedIn: false })
  for (const width of [1280, 390, 375]) {
    test(`KAN-14831: first paint and late secure reply at width ${width}`, async ({ page, account }, info) => {
      account.printers = []
      await page.setViewportSize({ width, height: 800 })
      await certificate(page)
      await lna(page, 'granted', IP)
      await hosted(page, { rows: [row({ access: 'open' })], status: 200, delay: 0 })
      let release!: () => void
      const gate = new Promise<void>(resolve => { release = resolve })
      await page.route(`https://${SECURE}/**`, async route => { await gate; await route.fallback().catch(() => {}) })
      try {
        await page.goto(`${HOSTED}/?view=${width === 375 ? 'list' : 'grid'}`)
        const tile = page.getByTestId((width === 375 ? 'found-found:' : 'printer-tile-found:') + ID)
        await expect(tile).toContainText(/Checking|Not reachable from here/)
        await expect(tile).not.toContainText(/Idle|Ready|Nearby|Offline|On this network/i)
        await expect(page.getByTestId('strip-online')).toContainText('0 online')
        await tile.locator('.printer-more').click()
        await expect(page.locator('[data-action="estop"]:visible').first()).toBeVisible()
        await page.keyboard.press('Escape')
        const start = await page.evaluate(() => performance.now())
        await tile.getByTestId(width === 375 ? 'found-connect' : 'home-card-open-found:' + ID).click()
        const help = page.getByTestId('listing-help')
        await expect(help).toBeVisible({ timeout: 2000 })
        await expect(help).toContainText(/same Wi-Fi.*screen.*account.*anywhere/i)
        await expect(help).not.toContainText(IP)
        await expect(headerStop(page)).toBeVisible()
        const ms = await page.evaluate(() => new Promise<number>(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
        info.annotations.push({ type: 'help-ms', description: String(ms - start) })
      } finally { release() }
      await expect(temperature(page)).toBeVisible()
    })
  }
})

// KAN-14835: the ordinary instructions stay until the secure name has actually failed.
test.describe('KAN-14835 unlinked printer', () => {
  test.use({ signedIn: false })
  for (const width of [390, 1280]) {
    test(`KAN-14831: Checking until the identity request fails at ${width}`, async ({ page, account }) => {
      account.printers = []
      await page.setViewportSize({ width, height: 800 })
      await lna(page, 'granted', IP)
      await hosted(page, { rows: [row({ access: 'open' })], status: 200, delay: 0 })
      let release!: () => void
      const held = new Promise<void>(resolve => { release = resolve })
      const identity = `https://${SECURE}/server/muon/identity`
      await page.route(identity, async route => {
        await held
        await route.abort('namenotresolved').catch(() => {})
      })
      const request = page.waitForRequest(identity)
      const tile = page.getByTestId('printer-tile-found:' + ID)
      try {
        await page.goto(`${HOSTED}/?view=grid`)
        await request
        await expect(tile.getByTestId('card-state-pill')).toHaveText('Checking')
        await expect(tile).not.toContainText('Not reachable from here')
      } finally { release() }
      await expect(tile.getByTestId('card-state-pill')).toHaveText('Not reachable from here')
      await expectOnlyWho(page)
    })

    test(`KAN-14835: a silent name only suggests a power cycle after idle at ${width}`, async ({ page, account }) => {
      account.printers = []
      await page.setViewportSize({ width, height: 800 })
      await lna(page, 'granted', IP)
      await hosted(page, { rows: [row({ access: 'open' })], status: 200, delay: 0 })
      await page.route(`https://${SECURE}/**`, route => route.abort('namenotresolved'))
      await page.route(`http://localhost:${MOCK_PORT}/**`, route => route.abort('addressunreachable'))
      await page.goto(`${HOSTED}/${SLUG}`)
      const help = page.getByTestId('listing-help')
      const possible = 'It may have changed its Wi-Fi.'
      await expect(help).toHaveText(possible)
      for (const state of ['printing', 'standby', 'paused']) {
        await page.evaluate(async ({ id, state }) => {
          const { cloudState } = await import(/* @vite-ignore */ '/src/services/muon-cloud/state.ts' as string)
          cloudState.status = { ...cloudState.status, [id]: { reachable: false, state, lastContactAt: Date.now(), updatedAt: Date.now() } }
        }, { id: ID, state })
        await expect(help).toHaveText(state === 'standby' ? possible + ' Switch it off and on again only if it is still idle.' : possible)
        await expect(headerStop(page)).toBeVisible()
      }
      await expectOnlyWho(page)
    })
  }
})

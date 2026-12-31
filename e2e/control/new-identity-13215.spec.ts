/**
 * KAN-13215: a printer saved here that was installed afresh has a new identity at its old address. Its page works as
 * before, a stop goes out at once, and what is said of it is true: never "Stopped", and by the name it gives either a
 * different printer or one set up afresh. Another printer that is known here is a different matter: its connection is
 * closed, with a sentence that names it.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { MOCK_PORT } from '../ports'
import { PRESETS, usePrinter } from './printer'
import { headerStop, pressStop } from './stop-press'
import { cardsStill } from './cards-still'

test.use({ serviceWorkers: 'block' })

const HERE = `http://localhost:${MOCK_PORT}`
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
/** The identity the mock printer gives. */
const NEW_ID = 'mockendpointboxwood367a'
const OLD_ID = 'e5'.repeat(32)
const HAZEL_ID = 'a7'.repeat(32)
/** What is said of an id saved nowhere here that answers at Boxwood's address under another name. */
const DIFFERENT_AT_BOXWOOD = "A different printer is at Boxwood's address. Use the stop on the printer's screen if it shows one, or switch it off at the power."

/** Boxwood saved under its old identity, at the address where the mock answers with the new one. */
async function saved (page: Page, others: Array<Record<string, unknown>> = [], identity = () => NEW_ID) {
  const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  printer.state.answers['printer.emergency_stop'] = 'ok'
  // One printer: it says the same over its socket as to a request.
  printer.state.answers['server.muon.identity'] = () => ({ endpoint_id: identity(), name: 'Wellie', display: 'Wellie' })
  const posts: string[] = []
  await page.route(`${HERE}/server/muon/identity`, route => route.fulfill({ json: { result: { endpoint_id: identity(), name: 'Wellie', display: 'Wellie' } }, headers: CORS }))
  await page.route(`${HERE}/printer/emergency_stop`, route => {
    if (route.request().method() === 'POST') posts.push(route.request().url())
    return route.fulfill({ json: { result: 'ok' }, headers: CORS })
  })
  await page.addInitScript(([url, id, others]) => {
    localStorage.setItem('appInstances', JSON.stringify([
      { name: 'Boxwood', apiUrl: url, socketUrl: `${(url as string).replace('http', 'ws')}/websocket`, active: true, endpointId: id }, ...(others as unknown[])
    ]))
  }, [HERE, OLD_ID, others] as const)
  await page.goto('/wifi')
  await ready(page)
  return { printer, stops: () => posts.length + printer.called('printer.emergency_stop').length }
}

const connected = (page: Page) => page.evaluate(() => (document.querySelector('.v-application') as any).__vue__.$store.state.socket.open)

test('installed afresh: the page works, a stop goes out at once, and the words are true', async ({ page }) => {
  const { stops } = await saved(page)
  await page.waitForTimeout(5000)
  expect(await connected(page), 'the page keeps its connection').toBe(true)
  await expect(page.getByTestId('connection-reconnecting')).toHaveCount(0)
  await expect(headerStop(page)).toBeVisible()
  await pressStop(page)
  await expect.poll(stops, { timeout: 1500 }).toBeGreaterThan(0)
  const notice = page.getByTestId('stop-notice')
  // By another name than its own: a different printer is said, with what to do.
  await expect(notice).toContainText('Boxwood: not confirmed.')
  await expect(notice).toContainText(DIFFERENT_AT_BOXWOOD)
  await expect(notice).not.toContainText(/stopped\.|new identity/i)
  await page.waitForTimeout(5000)
  await expect(notice).toContainText(DIFFERENT_AT_BOXWOOD)
  expect(await connected(page), 'and after the stop').toBe(true)
})

test('another printer known here has the address: the connection ends, the page says which one, and a stop does not go there', async ({ page }) => {
  let id = NEW_ID
  const { stops } = await saved(page, [{ name: 'Wellie', apiUrl: 'http://192.168.1.77', socketUrl: 'ws://192.168.1.77/websocket', active: false, endpointId: NEW_ID }], () => id)
  const bar = page.getByTestId('connection-reconnecting')
  await expect(bar).toContainText('Wellie answered instead of Boxwood')
  await expect(bar).toContainText('Wellie is under All printers.')
  expect(await connected(page)).toBe(false)
  await expect(headerStop(page)).toBeVisible()
  // The address is only asked, and there is no other way: said at once.
  await pressStop(page)
  const notice = page.getByTestId('stop-notice')
  await expect(notice).toContainText('NOT stopped: nothing was sent to Boxwood', { timeout: 1500 })
  await expect(notice).toContainText("Wellie was the last to answer at Boxwood's address, and has its own stop under All printers. To stop Boxwood, use the stop on its own screen if it shows one, or switch it off at the power.")
  await page.waitForTimeout(3000)
  expect(stops()).toBe(0)
  // Boxwood is back there: the open question is answered, and the stop goes.
  id = OLD_ID
  await page.getByTestId('stop-try-again').click()
  await expect.poll(stops, { timeout: 3000 }).toBeGreaterThan(0)
  await expect(notice).toContainText('Boxwood stopped.')
})

test('installed afresh while its page is open: the page connects again by itself and works on', async ({ page }) => {
  let id = OLD_ID
  const { printer, stops } = await saved(page, [], () => id)
  await expect.poll(() => connected(page)).toBe(true)
  const opens = printer.socketOpens
  id = NEW_ID
  await printer.dropSocket()
  await expect.poll(() => printer.socketOpens, { timeout: 20_000 }).toBeGreaterThan(opens)
  // Who is there has been asked by then, and does not end it.
  await page.waitForTimeout(3000)
  expect(await connected(page)).toBe(true)
  await expect(page.getByTestId('connection-reconnecting')).toHaveCount(0)
  await pressStop(page)
  await expect.poll(stops, { timeout: 1500 }).toBeGreaterThan(0)
  await expect(page.getByTestId('stop-notice')).toContainText(DIFFERENT_AT_BOXWOOD)
})

test('installed afresh, and linked while its page is open: the stop still goes at once to the printer the page shows', async ({ page }) => {
  const { stops } = await saved(page)
  await page.waitForTimeout(3000)
  await page.evaluate(async id => {
    const { cloudState } = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'state.ts'].join('/'))
    cloudState.printers = [{ id, name: 'Wellie', model: 'M1', role: 'owner', online: true, state: 'idle', last_seen_at: null }]
  }, NEW_ID)
  await page.waitForTimeout(1000)
  expect(await connected(page)).toBe(true)
  await pressStop(page)
  // Over the open connection and at the address.
  await expect.poll(stops, { timeout: 1500 }).toBe(2)
  const notice = page.getByTestId('stop-notice')
  await expect(notice).toContainText("NOT confirmed: Wellie answers at Boxwood's address and took the stop")
  await page.waitForTimeout(3000)
  await expect(notice).not.toContainText(/stopped\./i)
  expect(await connected(page)).toBe(true)
})

const STRANGER = 'f7'.repeat(32)
type Said = { id: string, name: string }

/**
 * Hazel, saved at an old plain address where a printer answers that says it is `by.request` to a request and `by.socket`
 * over a WebSocket. A real printer says the same over both. Returns the stops that reached it, over each. `after`: how long
 * a request takes.
 */
async function hazelMoved (page: Page, by: { request: Said, socket: Said }, after = 0) {
  const sent = { request: [] as string[], socket: [] as string[] }
  const identity = ({ id, name }: Said) => ({ endpoint_id: id, name, display: name })
  const state = { after: 0 }
  await page.route('http://192.168.1.77/**', async route => {
    const { pathname } = new URL(route.request().url())
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    if (state.after) await new Promise(resolve => setTimeout(resolve, state.after))
    if (pathname === '/server/muon/identity') return route.fulfill({ json: identity(by.request), headers: CORS }).catch(() => {})
    if (pathname !== '/printer/emergency_stop') return route.abort().catch(() => {})
    sent.request.push(pathname)
    return route.fulfill({ json: { result: 'ok' }, headers: CORS }).catch(() => {})
  })
  // Answered here: a test must not depend on what stands at this address on the network it runs in.
  await page.routeWebSocket(/^ws:\/\/192\.168\.1\.77\//, ws => ws.onMessage(message => {
    const { id, method } = JSON.parse(String(message))
    if (method === 'printer.emergency_stop') sent.socket.push(method)
    ws.send(JSON.stringify({ jsonrpc: '2.0', id, result: method === 'server.muon.identity' ? identity(by.socket) : 'ok' }))
  }))
  // A saved card is under "offline" once the search is through (discovery.ts). With the list of who else is there, as a printer
  // serves it, that takes the addresses known here; without it, all of a dozen networks, and as long as the computer needs (KAN-14379).
  await page.route('**/muon/lan-printers.json', route => route.fulfill({ json: { version: 1, printers: [] } }).catch(() => {}))
  await saved(page, [{ name: 'Hazel', apiUrl: 'http://192.168.1.77', socketUrl: 'ws://192.168.1.77/websocket', active: false, endpointId: HAZEL_ID }])
  await page.goto('/')
  await ready(page)
  // The printer the search finds at that address gets a card of its own, beside the one that is saved.
  if (by.request.id !== HAZEL_ID) {
    await expect(hazelIn(page, 'found')).toBeVisible({ timeout: 30_000 })
    await expect(hazelIn(page, 'offline')).toBeVisible({ timeout: 30_000 })
  }
  await cardsStill(page)
  state.after = after
  return sent
}
const NEW_HAZEL = { id: STRANGER, name: 'Hazel' }
const OLD_HAZEL = { id: HAZEL_ID, name: 'Hazel' }
/** The menu of a card in one section: the printers found and not saved, or the saved ones that don't answer as themselves. */
const hazelIn = (page: Page, section: 'found' | 'offline' | null) =>
  (section ? page.getByTestId(section === 'found' ? /^found(-late)?$/ : section) : page.getByRole('main')).getByRole('button', { name: /^(More actions for|Options for) (Hazel|Smew)$/ }).first()
const stopHazel = async (page: Page, section: 'found' | 'offline' | null) => {
  await hazelIn(page, section).click()
  await page.getByRole('menuitem', { name: /^Emergency stop/ }).click()
}

/** By its own name it is most likely the one that is meant: what to do now comes first (KAN-14344). */
const SET_UP_AFRESH = 'It may have been set up afresh: add it again afterwards.'

test('set up afresh while the page was open, which still has it under its old identity: its card\'s stop goes to it (KAN-14344)', async ({ page }) => {
  const by: { request: Said, socket: Said } = { request: OLD_HAZEL, socket: OLD_HAZEL }
  const sent = await hazelMoved(page, by)
  Object.assign(by, { request: NEW_HAZEL, socket: NEW_HAZEL })
  await stopHazel(page, null)
  await expect.poll(() => sent.request.length, { timeout: 1900 }).toBe(1)
  const notice = page.getByTestId('stop-notice')
  await expect(notice).toContainText("Hazel: not confirmed.Use the stop on the printer's screen if it shows one, or switch it off at the power.")
  await expect(notice).toContainText(SET_UP_AFRESH)
  await page.waitForTimeout(6500)
  await expect(notice).not.toContainText(/stopped\./i)
  expect(sent.request).toHaveLength(1)
  expect(sent.socket.length).toBeLessThanOrEqual(1)
})

test('set up afresh, from its own page that is not connected: the stop goes to its saved address (KAN-14344)', async ({ page }) => {
  const by: { request: Said, socket: Said } = { request: OLD_HAZEL, socket: OLD_HAZEL }
  const sent = await hazelMoved(page, by)
  const at = await page.getByRole('link', { name: 'Open Hazel' }).first().getAttribute('href')
  Object.assign(by, { request: NEW_HAZEL, socket: NEW_HAZEL })
  // Within the app, as with Back: Control stays on Boxwood, as somebody else answers at Hazel's address.
  await page.evaluate(to => (document.querySelector('.v-application') as any).__vue__.$router.push(to), at)
  await expect(page).toHaveURL(/\/hazel-/)
  await expect(headerStop(page)).toBeVisible()
  await expect(page.getByRole('main')).toContainText("Couldn't open Hazel")
  expect(sent).toEqual({ request: [], socket: [] })
  await pressStop(page)
  await expect.poll(() => sent.request.length, { timeout: 1900 }).toBe(1)
  const notice = page.getByTestId('stop-notice')
  // Until it is open the page may call it by its own address.
  await expect(notice).toContainText(/Hazel(-\w+)?: not confirmed\.Use the stop on the printer's screen if it shows one, or switch it off at the power\./)
  await expect(notice).toContainText(SET_UP_AFRESH)
  await page.waitForTimeout(6500)
  await expect(notice).not.toContainText(/stopped\./i)
  expect(sent.request).toHaveLength(1)
  expect(sent.socket.length).toBeLessThanOrEqual(1)
})

test('installed afresh, from its saved card on the printers page: the stop goes out, and it is said what to do', async ({ page }) => {
  const sent = await hazelMoved(page, { request: NEW_HAZEL, socket: NEW_HAZEL })
  await stopHazel(page, 'offline')
  await expect.poll(() => sent.request.length, { timeout: 1900 }).toBe(1)
  const notice = page.getByTestId('stop-notice')
  await expect(notice).toContainText('Hazel: not confirmed.')
  await expect(notice).toContainText(SET_UP_AFRESH)
  await page.waitForTimeout(5000)
  await expect(notice).not.toContainText(/stopped\./i)
  // Once over each.
  expect(sent.request).toHaveLength(1)
  expect(sent.socket.length).toBeLessThanOrEqual(1)
})

test('installed afresh, from the card of the printer that was found at that address: the stop is for that one, and it is said to be stopped', async ({ page }) => {
  const sent = await hazelMoved(page, { request: NEW_HAZEL, socket: NEW_HAZEL })
  await stopHazel(page, 'found')
  await expect.poll(() => sent.request.length + sent.socket.length, { timeout: 1900 }).toBeGreaterThan(0)
  await expect(page.getByTestId('stop-notice')).toContainText('Hazel stopped.')
})

for (const [how, by, after, section] of [
  ['the request a new one, the socket the saved one', { request: NEW_HAZEL, socket: OLD_HAZEL }, 0, 'offline'],
  ['the socket the saved one, the request a new one after it', { request: NEW_HAZEL, socket: OLD_HAZEL }, 400, 'offline'],
  ['the socket a new one, the request the saved one after it', { request: OLD_HAZEL, socket: NEW_HAZEL }, 400, null]
] as const) {
  test(`two printers name themselves at Hazel's address, ${how}: never "Stopped" (KAN-14154)`, async ({ page }) => {
    const sent = await hazelMoved(page, by, after)
    await stopHazel(page, section)
    await expect.poll(() => sent.request.length + sent.socket.length, { timeout: 1900 }).toBeGreaterThan(0)
    const notice = page.getByTestId('stop-notice')
    // The headline goes by which of them is heard first. One of the two has an id nobody here knows (KAN-14331).
    const said = async () => {
      await expect(notice).toContainText(/not confirmed/i)
      await expect(notice).toContainText("A different printer is at Hazel's address.")
    }
    await said()
    await page.waitForTimeout(6500)
    await said()
    await expect(notice).not.toContainText(/stopped\./i)
  })
}

test('Hazel is only online in the account, and an id saved nowhere answers at her saved address under another name: her card\'s stop goes there, never "Stopped"', async ({ page }) => {
  const sent = await hazelMoved(page, { request: { id: STRANGER, name: 'Smew' }, socket: { id: STRANGER, name: 'Smew' } })
  await page.evaluate(async id => {
    const { cloudState } = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'state.ts'].join('/'))
    cloudState.printers = [{ id, name: 'Hazel', model: 'M1', role: 'owner', online: true, state: 'idle', last_seen_at: null }]
  }, HAZEL_ID)
  await cardsStill(page)
  await page.getByRole('button', { name: /^(More actions for|Options for) Hazel$/ }).first().click()
  await page.getByRole('menuitem', { name: /^Emergency stop/ }).click()
  // Being online in the account proves nothing in this press, and its own key says nothing here: in doubt, the stop goes.
  await expect.poll(() => sent.request.length + sent.socket.length, { timeout: 1900 }).toBeGreaterThan(0)
  const notice = page.getByTestId('stop-notice')
  await expect(notice).toContainText('Hazel: not confirmed.')
  await expect(notice).toContainText("A different printer is at Hazel's address. Use the stop on the printer's screen if it shows one, or switch it off at the power.")
  await page.waitForTimeout(6500)
  await expect(notice).not.toContainText(/stopped\.|new identity/i)
})

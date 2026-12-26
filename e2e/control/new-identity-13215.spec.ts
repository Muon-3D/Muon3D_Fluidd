/**
 * KAN-13215: a printer saved here that was installed afresh has a new identity at its old address. Its page works as
 * before, a stop goes out at once, and what is said of it is true: never "Stopped", but that the identity is new. Another
 * printer that is known here is a different matter: its connection is closed, with a sentence that names it.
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
  await expect(notice).toContainText('has a new identity')
  await expect(notice).toContainText('It calls itself Wellie and took the stop.')
  await expect(notice).toContainText('installed afresh')
  await expect(notice).not.toContainText(/stopped\./i)
  await page.waitForTimeout(5000)
  await expect(notice).toContainText('has a new identity')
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
  await expect(notice).toContainText("Wellie was the last to answer at Boxwood's address, and has its own stop under All printers. Stop Boxwood on its own screen, or unplug it.")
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
  await expect(page.getByTestId('stop-notice')).toContainText('has a new identity')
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

/** Hazel, saved at an old plain address where a printer with another id answers. Returns the stops that reached that one. */
async function hazelMoved (page: Page, name: string) {
  const sent: string[] = []
  await page.route('http://192.168.1.77/**', route => {
    const { pathname } = new URL(route.request().url())
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    if (pathname === '/server/muon/identity') return route.fulfill({ json: { endpoint_id: 'f7'.repeat(32), name, display: name }, headers: CORS })
    if (pathname !== '/printer/emergency_stop') return route.abort()
    sent.push(pathname)
    return route.fulfill({ json: { result: 'ok' }, headers: CORS })
  })
  await saved(page, [{ name: 'Hazel', apiUrl: 'http://192.168.1.77', socketUrl: 'ws://192.168.1.77/websocket', active: false, endpointId: HAZEL_ID }])
  await page.goto('/')
  await ready(page)
  await cardsStill(page)
  return sent
}
const stopHazel = async (page: Page) => {
  await page.getByRole('button', { name: /^(More actions for|Options for) Hazel$/ }).first().click()
  await page.getByRole('menuitem', { name: /^Emergency stop/ }).click()
}

test('installed afresh, from its card on the printers page: the stop goes out, and the words are the same', async ({ page }) => {
  const sent = await hazelMoved(page, 'Hazel')
  await stopHazel(page)
  await expect.poll(() => sent.length, { timeout: 1900 }).toBe(1)
  const notice = page.getByTestId('stop-notice')
  await expect(notice).toContainText("NOT confirmed: the printer at Hazel's address has a new identity")
  await expect(notice).toContainText('It calls itself Hazel and took the stop.')
  await page.waitForTimeout(5000)
  await expect(notice).not.toContainText(/stopped\./i)
  expect(sent).toHaveLength(1)
})

test('Hazel is online in the account and a stranger has her old address: her card\'s stop never goes to the stranger', async ({ page }) => {
  const sent = await hazelMoved(page, 'Smew')
  await page.evaluate(async id => {
    const { cloudState } = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'state.ts'].join('/'))
    cloudState.printers = [{ id, name: 'Hazel', model: 'M1', role: 'owner', online: true, state: 'idle', last_seen_at: null }]
  }, HAZEL_ID)
  await cardsStill(page)
  await stopHazel(page)
  await page.waitForTimeout(7000)
  expect(sent).toEqual([])
  await expect(page.getByTestId('stop-notice')).not.toContainText('Smew')
})

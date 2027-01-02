/**
 * KAN-12607: an emergency stop is never lost in silence. The connection drops while "Stop the printer now?" is open, and
 * the person presses "Stop now": the stop still arrives, over plain HTTP, or Control says loudly that it did not.
 */
import type { Page, Route } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { ROUTE_PRINTER, useAllRoutes } from '../fakes/routes'
import { MOCK_PORT } from '../ports'
import { usePrinter, PRESETS, type PrinterHandle } from './printer'
import { pressStop, headerStop } from './stop-press'

test.use({ serviceWorkers: 'block' })

const STOP_URL = new RegExp(`:${MOCK_PORT}/printer/emergency_stop$`)
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }

/** Answers the printer's HTTP stop with `answer`, and counts the ones that came. */
async function httpStop (page: Page, answer: (route: Route) => Promise<void>) {
  const seen: Array<Record<string, string>> = []
  await page.route(STOP_URL, async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    seen.push(route.request().headers())
    await answer(route)
  })
  return seen
}

const taken = (route: Route) => route.fulfill({ json: { result: 'ok' }, headers: CORS })

/** The mock says who it is, over the socket and at its address. `says: false` is an older printer, which has no way to. */
async function openStored (page: Page, open: (path: string) => Promise<void>, says = true): Promise<PrinterHandle> {
  const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  printer.state.answers['printer.emergency_stop'] = 'ok'
  if (!says) {
    printer.state.failOn['server.muon.identity'] = 'Method not found'
    await page.route(`http://localhost:${MOCK_PORT}/server/muon/identity`, route => route.fulfill({ status: 404, json: {}, headers: CORS }))
  }
  await open('/')
  if (!says) {
    // With no name of its own, its page is the one named after its address.
    const slug = () => page.evaluate(async () => (await import(/* @vite-ignore */ ['', 'src', 'services', 'printer-pages', 'index.ts'].join('/'))).activeSlug() as string | null)
    await expect.poll(slug).toMatch(/^localhost/)
    await page.goto(`/${await slug()}`)
    await ready(page)
  }
  await expect(headerStop(page)).toBeEnabled()
  await page.evaluate(async () => {
    const { default: store } = await import(/* @vite-ignore */ ['', 'src', 'store', 'index.ts'].join('/'))
    // A value an older Control saved: the stop must not ask because of it.
    store.state.config.uiSettings.general.confirmOnEstop = true
  })
  return printer
}

const notice = (page: Page) => page.getByTestId('stop-notice')

test('the socket is cut: one press stops the printer over HTTP, with no question', async ({ page, open }) => {
  const printer = await openStored(page, open)
  const stops = await httpStop(page, taken)
  await printer.offline()
  await expect(page.getByTestId('connection-reconnecting')).toBeVisible()

  await pressStop(page)
  await expect.poll(() => stops.length, { timeout: 4000 }).toBeGreaterThan(0)
  await expect(notice(page)).toContainText('stopped.')
  expect(printer.called('printer.emergency_stop')).toHaveLength(0)
  // The mock's address is plain http and never got a sign-in: it gets none now.
  for (const headers of stops) expect(headers.authorization).toBeUndefined()
})

test('an older printer that cannot say who it is: the stop goes, and is not called confirmed', async ({ page, open }) => {
  const printer = await openStored(page, open, false)
  const stops = await httpStop(page, taken)
  await printer.offline()
  await expect(page.getByTestId('connection-reconnecting')).toBeVisible()

  await pressStop(page)
  await expect.poll(() => stops.length, { timeout: 4000 }).toBeGreaterThan(0)
  await expect(notice(page)).toContainText('NOT confirmed: sent to', { timeout: 5000 })
  await expect(notice(page)).toContainText("Use the stop on the printer's screen if it shows one, or switch it off at the power.")
})

test('an older printer that cannot say who it is, on its open socket: its own answer is the proof', async ({ page, open }) => {
  const printer = await openStored(page, open, false)
  await httpStop(page, taken)
  await pressStop(page)
  await expect(notice(page)).toContainText('stopped.')
  expect(printer.called('printer.emergency_stop')).toHaveLength(1)
})

test('nothing answers: Control says the stop is not confirmed, and Try again works', async ({ page, open }) => {
  const printer = await openStored(page, open)
  let reachable = false
  const stops = await httpStop(page, route => reachable ? taken(route) : route.abort('connectionrefused'))
  await printer.offline()
  await expect(page.getByTestId('connection-reconnecting')).toBeVisible()

  await pressStop(page)
  // It was sent towards the printer and nothing came back: nobody can say it did not arrive.
  // While the press lasts (KAN-13527), then the final words as it is given up.
  await expect(notice(page)).toContainText('Boxwood: not confirmed yet. Still trying.', { timeout: 4000 })
  await expect(notice(page)).toContainText("Boxwood's stop is not confirmed.", { timeout: 10_000 })
  await expect(notice(page)).toHaveAttribute('role', 'alert')
  await expect(notice(page)).toContainText("Use the stop on the printer's screen if it shows one, or switch it off at the power.")
  await expect(notice(page)).toContainText('switch it off')
  // Given up, and said so: it is never sent later, though the printer comes back.
  await expect(notice(page)).toContainText('will not be sent later', { timeout: 10_000 })
  const tried = stops.length
  reachable = true
  printer.online()
  await expect(page.getByTestId('connection-reconnecting')).toHaveCount(0, { timeout: 40_000 })
  await page.waitForTimeout(1500)
  expect(printer.called('printer.emergency_stop')).toHaveLength(0)
  expect(stops).toHaveLength(tried)

  await notice(page).getByRole('button', { name: 'Try again' }).click()
  await expect.poll(() => printer.called('printer.emergency_stop').length + stops.length - tried).toBeGreaterThan(0)
  await expect(notice(page)).toContainText('stopped.')
})

test('the button and the key still stop the printer while Control is reconnecting', async ({ page, open, isMobile }) => {
  const printer = await openStored(page, open)
  const stops = await httpStop(page, taken)
  await printer.offline()
  await expect(page.getByTestId('connection-reconnecting')).toBeVisible()
  await expect(headerStop(page)).toBeEnabled()
  await pressStop(page)
  await expect.poll(() => stops.length).toBeGreaterThan(0)
  await expect(notice(page)).toContainText('stopped.')
  if (isMobile) return
  const before = stops.length
  await page.keyboard.press('Control+Shift+E')
  await expect.poll(() => stops.length).toBeGreaterThan(before)
})

test('a socket that took the stop and went quiet is not trusted: the stop goes over HTTP too', async ({ page, open }) => {
  const printer = await openStored(page, open)
  const stops = await httpStop(page, taken)
  printer.state.dropOn['printer.emergency_stop'] = true
  await pressStop(page)
  await expect.poll(() => printer.called('printer.emergency_stop').length).toBe(1)
  await expect.poll(() => stops.length).toBeGreaterThan(0)
  await expect(notice(page)).toContainText('stopped.')
})

test.describe('two printers: only the one it was pressed for', () => {
  test.use({ signedIn: true })

  const HERE = `http://localhost:${MOCK_PORT}`
  /** The local printer's own id. The account's printer, opened through Muon3D before, is ROUTE_PRINTER. */
  const LOCAL_ID = 'b0c5'.repeat(16)

  /** Boxwood is open at its address; Oak, on the account, is the last printer opened through Muon3D. */
  async function lastActiveIsOak (page: Page, account: Parameters<typeof useAllRoutes>[1], atAddress: { endpoint_id: string, display: string }) {
    await useAllRoutes(page, account, { lan: true })
    account.printers[0].name = 'Oak'
    await page.route(`${HERE}/server/muon/identity`, route => {
      const identity = { name: atAddress.display, display: atAddress.display, derived_name: atAddress.display.toLowerCase(), suffix: '367a', endpoint_id: atAddress.endpoint_id }
      return route.fulfill({ json: { ...identity, result: identity }, headers: CORS })
    })
    await page.addInitScript(({ here, id, oak }) => {
      localStorage.setItem('muon.cloud.active', oak)
      localStorage.setItem('appInstances', JSON.stringify([{
        active: true, name: 'Boxwood', endpointId: id, mdnsHost: 'muon-boxwood-367a.local', apiUrl: here, socketUrl: here.replace(/^http/, 'ws') + '/websocket'
      }]))
    }, { here: HERE, id: LOCAL_ID, oak: ROUTE_PRINTER.id })
    // Every stop that comes through Muon3D: the fake client marks its requests with the route.
    const throughMuon3d: string[] = []
    await page.route(/\/printer\/emergency_stop\?e2e_route=/, route => { throughMuon3d.push(route.request().url()); return taken(route) })
    return throughMuon3d
  }

  const identityOf = (name: string, endpoint_id: string) => ({ name, display: name, derived_name: name.toLowerCase(), suffix: '367a', endpoint_id })
  const WALNUT = identityOf('Walnut', 'c0de'.repeat(16))
  /** Walnut is a printer this browser has: known to be another one (one it does not have: new-identity-13215.spec.ts). */
  const walnutIsSaved = (page: Page) => page.addInitScript(id => {
    const saved = JSON.parse(localStorage.getItem('appInstances') ?? '[]')
    localStorage.setItem('appInstances', JSON.stringify([...saved, { active: false, name: 'Walnut', endpointId: id, apiUrl: 'http://192.0.2.9', socketUrl: 'ws://192.0.2.9/websocket' }]))
  }, WALNUT.endpoint_id)

  /**
   * Boxwood's page, on its own address, with Oak still the id left in storage. No question first: an account's settings
   * load late. `socketSays`: who answers on the open socket; null for a printer that cannot say.
   */
  async function onBoxwood (page: Page, open: (path: string) => Promise<void>, socketSays: ReturnType<typeof identityOf> | null = identityOf('Boxwood', LOCAL_ID)) {
    const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    printer.state.answers['printer.emergency_stop'] = 'ok'
    if (socketSays) printer.state.answers['server.muon.identity'] = socketSays
    else {
      // The mock's own identity answer comes before `failOn`, so it is taken away for this to be a printer that cannot say.
      delete printer.state.answers['server.muon.identity']
      printer.state.failOn['server.muon.identity'] = 'Method not found'
    }
    await open('/')
    await expect(headerStop(page)).toBeEnabled()
    expect(await page.evaluate(async () => {
      const { default: store } = await import(/* @vite-ignore */ ['', 'src', 'store', 'index.ts'].join('/'))
      const { cloudState } = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'state.ts'].join('/'))
      return [store.state.config.apiUrl, cloudState.activePrinterId]
    })).toEqual([HERE, ROUTE_PRINTER.id])
    return printer
  }

  test('a local printer goes quiet: its stop never goes to the account printer that was open before', async ({ page, account, open }) => {
    const oakStops = await lastActiveIsOak(page, account, { endpoint_id: LOCAL_ID, display: 'Boxwood' })
    const printer = await onBoxwood(page, open)
    // Boxwood takes the stop and says nothing, over the socket and over HTTP, so every other way is tried.
    printer.state.dropOn['printer.emergency_stop'] = true
    const stops = await httpStop(page, () => new Promise(() => { /* never answers */ }))
    await pressStop(page)
    await expect.poll(() => stops.length).toBeGreaterThan(0)
    await expect(notice(page)).toContainText('Boxwood: not confirmed yet. Still trying.', { timeout: 5000 })
    await expect(notice(page)).toContainText('will not be sent later', { timeout: 10_000 })
    expect(oakStops).toEqual([])
  })

  test('another printer now has the address: it is not called stopped, and the notice says what to do', async ({ page, account, open }) => {
    await lastActiveIsOak(page, account, { endpoint_id: LOCAL_ID, display: 'Boxwood' })
    await walnutIsSaved(page)
    // The one that answers on the socket cannot say who it is; the address can.
    await onBoxwood(page, open, null)
    await page.route(`${HERE}/server/muon/identity`, route => route.fulfill({ json: { ...WALNUT, result: WALNUT }, headers: CORS }))
    await pressStop(page)
    await expect(notice(page)).toContainText('NOT stopped: the stop reached a different printer, not Boxwood', { timeout: 5000 })
    await expect(notice(page)).toContainText("Walnut is at Boxwood's address now")
    await expect(notice(page)).toHaveAttribute('role', 'alert')
  })

  /** The stops the open socket was given. */
  const overSocket = (printer: Awaited<ReturnType<typeof usePrinter>>) => printer.called('printer.emergency_stop').length
  /** From now on: all the notice says, at every moment, and the stops that go to Walnut's own address, by request or connection. */
  const watched = async (page: Page, walnutAt: string) => {
    const toWalnut: string[] = []
    const at = walnutAt.replaceAll('.', '\\.')
    await page.route(new RegExp(`^https?://${at}/`), route => {
      if (route.request().url().includes('emergency_stop')) toWalnut.push('request')
      return route.abort()
    })
    await page.routeWebSocket(new RegExp(`^wss?://${at}/`), ws => ws.onMessage(m => { if (String(m).includes('emergency_stop')) toWalnut.push('connection') }))
    return {
      toWalnut,
      start: () => page.evaluate(() => {
        const said: string[] = (window as any).__said = []
        const look = () => {
          const text = document.querySelector('[data-tid="stop-notice"]')?.textContent?.replace(/\s+/g, ' ').trim()
          if (text && said[said.length - 1] !== text) said.push(text)
        }
        new MutationObserver(look).observe(document.body, { childList: true, subtree: true, characterData: true })
        look()
      })
    }
  }
  /** So many over the sockets there, the page's own and the stop's, and still so many when the press is over: never confirmed. */
  const exactly = async (page: Page, printer: Awaited<ReturnType<typeof usePrinter>>, sent: number, toWalnut: string[]) => {
    await expect.poll(() => overSocket(printer)).toBe(sent)
    await expect(notice(page)).toContainText('Muon3D Print has given up on this stop', { timeout: 9000 })
    expect(overSocket(printer), 'when the press is over').toBe(sent)
    await expect(notice(page)).toContainText(/not confirmed/i)
    const said = await page.evaluate(() => (window as any).__said as string[])
    expect(said.length, 'the whole press was recorded').toBeGreaterThan(1)
    expect(said.filter(text => /stopped\./i.test(text)), 'at any moment of the press').toEqual([])
    expect(toWalnut, 'to the other printer\'s own address').toEqual([])
  }

  test('the open socket has named another printer: that is what the page shows, so the stop goes to it at once, over it and at the address', async ({ page, account, open }) => {
    await lastActiveIsOak(page, account, { endpoint_id: LOCAL_ID, display: 'Boxwood' })
    await walnutIsSaved(page)
    const printer = await onBoxwood(page, open, WALNUT)
    // Nothing comes back from the address: the press is not confirmed, whatever the socket is.
    const stops = await httpStop(page, () => new Promise(() => { /* never answers */ }))
    const { toWalnut, start } = await watched(page, '192.0.2.9')
    await start()
    await pressStop(page)
    await expect.poll(() => stops.length).toBeGreaterThan(0)
    await expect(notice(page)).toContainText("NOT confirmed: Walnut answers at Boxwood's address and took the stop", { timeout: 5000 })
    // Its answer does not end the press either: once over the open connection, once over the stop's own.
    await exactly(page, printer, 2, toWalnut)
  })

  /** Boxwood's entry at this address, saved without an id, and the other printers that are saved. */
  const savedWithoutId = (page: Page, others: Array<{ name: string, endpointId: string }>) => page.addInitScript(({ here, others }) => {
    localStorage.setItem('appInstances', JSON.stringify([
      { active: true, name: 'Boxwood', apiUrl: here, socketUrl: here.replace(/^http/, 'ws') + '/websocket' },
      ...others.map((o, i) => ({ ...o, active: false, apiUrl: `http://192.0.2.${i + 1}`, socketUrl: `ws://192.0.2.${i + 1}/websocket` }))
    ]))
  }, { here: HERE, others })

  for (const [name, others, sent] of [
    ['a different saved printer', [{ name: 'Walnut', endpointId: WALNUT.endpoint_id }], 0],
    // It calls itself by another name than the entry, so its answer does not end the press (KAN-14331).
    ['a printer that is not saved', [], 2]
  ] as const) {
    test(`no id, and the socket named ${name}: ${sent ? 'once over it, and once over the stop\'s own connection, as nothing confirms it' : 'nothing goes over it'}`, async ({ page }) => {
      const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
      printer.state.answers['printer.emergency_stop'] = 'ok'
      printer.state.answers['server.muon.identity'] = WALNUT
      await page.route(`${HERE}/server/muon/identity`, route => route.fulfill({ status: 404, json: {}, headers: CORS }))
      await savedWithoutId(page, [...others])
      const { toWalnut, start } = await watched(page, '192.0.2.1')
      const stops = await httpStop(page, () => new Promise(() => { /* never answers */ }))
      await page.goto('/wifi')
      await ready(page)
      await expect.poll(() => printer.called('server.muon.identity').length).toBeGreaterThan(0)
      await start()
      await pressStop(page)
      await expect.poll(() => stops.length).toBeGreaterThan(0)
      await expect(notice(page)).toBeVisible()
      await exactly(page, printer, sent, toWalnut)
    })
  }
})

test('with no printer open, the key stops nothing and says so', async ({ page, isMobile }) => {
  test.skip(isMobile, 'a phone has no keys')
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  const stops = await httpStop(page, taken)
  await page.route('**/config.json', async route => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...await response.json(), endpoints: [], blacklist: ['localhost', '127.0.0.1'] } })
  })
  await page.addInitScript(id => {
    localStorage.setItem('muon.cloud.active', id)
    localStorage.setItem('appInstances', '[]')
  }, ROUTE_PRINTER.id)
  await page.goto('/')
  await ready(page)
  await page.keyboard.press('Control+Shift+E')
  await expect(notice(page)).toContainText('No printer is open')
  expect(stops).toHaveLength(0)
})

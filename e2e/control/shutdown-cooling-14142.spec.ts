/**
 * KAN-14142: a shut down that waits for the hot end to cool, and the connection drops meanwhile. Nothing is sent by itself
 * after a loss, and the page says that the printer was not switched off, also when it had to open the printer again. On a
 * page over http, as a printer serves it, and on an https page.
 */
import type { Page, WebSocketRoute } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { allowDirectHttp, expectOnlyWho, lna } from '../fakes/lna'
import { CONSOLE } from '../fakes/console'
import { muon3dOutOfReach, ROUTE_PRINTER, useAllRoutes } from '../fakes/routes'
import { MOCK_PORT, VITE_PORT } from '../ports'
import { overlay, PRESETS, usePrinter } from './printer'

test.use({ serviceWorkers: 'block' })
test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'wait' }) })

const HOSTED = 'https://control.e2e.test'
const IP = '192.168.1.20'
const WARM = { extruder: { temperature: 62, target: 0 }, heater_bed: { temperature: 24, target: 0 } }
const COOL = { extruder: { temperature: 40, target: 0 } }

/** What a test does with the printer, whichever way the page has it open. */
interface Warm {
  /** Its connection drops, and it is out of reach for this long. */
  drop: (ms: number) => Promise<void>
  coolDown: () => void
  opens: () => number
  shutdowns: () => number
}

async function overHttp (page: Page): Promise<Warm> {
  const printer = await usePrinter(page, { ...PRESETS.idleHomed(), ...WARM }, { ticks: false })
  printer.state.answers['machine.shutdown'] = 'ok'
  await page.goto('/system')
  await ready(page)
  return {
    drop: async ms => {
      if (!ms) return printer.dropSocket()
      await printer.offline()
      await page.waitForTimeout(ms)
      printer.online()
    },
    coolDown: () => printer.report(COOL),
    opens: () => printer.socketOpens,
    shutdowns: () => printer.calls.filter(c => c.method === 'machine.shutdown').length
  }
}

/** The printer's socket at its own address, which `usePrinter` does not hold: the stand-in printer's, warm and idle. */
async function atItsAddress (page: Page): Promise<Warm> {
  let status = { ...PRESETS.idleHomed(), ...WARM }
  let away = false
  let opens = 0
  let shutdowns = 0
  let at = Date.now() / 1000
  let live: WebSocketRoute | null = null
  await page.route(`http://localhost:${MOCK_PORT}/**`, route => away ? route.abort('connectionrefused') : route.fallback())
  await page.routeWebSocket(new RegExp(`^ws://${IP.replace(/\./g, '\\.')}(?::80)?/websocket`), socket => {
    if (away) return socket.close()
    opens++
    live = socket
    const target = new URL(socket.url())
    const server = new WebSocket(`ws://localhost:${MOCK_PORT}${target.pathname}${target.search}`)
    const waiting: string[] = []
    server.onopen = () => waiting.splice(0).forEach(message => server.send(message))
    server.onmessage = ({ data }) => {
      const message = JSON.parse(String(data))
      if (message.result?.status) message.result.status = overlay(message.result.status, status)
      if (message.method === 'notify_status_update') return
      socket.send(JSON.stringify(message))
    }
    socket.onMessage(data => {
      const { id, method } = JSON.parse(String(data))
      const mine: Record<string, unknown> = { 'server.muon.identity': { endpoint_id: ROUTE_PRINTER.id, name: ROUTE_PRINTER.name }, 'machine.shutdown': 'ok' }
      if (method === 'machine.shutdown') shutdowns++
      if (method in mine) return socket.send(JSON.stringify({ jsonrpc: '2.0', id, result: mine[method] }))
      if (server.readyState === WebSocket.OPEN) server.send(String(data))
      else waiting.push(String(data))
    })
    socket.onClose(() => server.close())
  })
  return {
    drop: async ms => {
      away = ms > 0
      await live?.close()
      await page.waitForTimeout(ms)
      away = false
    },
    coolDown: () => {
      status = { ...status, ...COOL }
      for (const change of [COOL, {}]) live?.send(JSON.stringify({ jsonrpc: '2.0', method: 'notify_status_update', params: [change, at += 5] }))
    },
    opens: () => opens,
    shutdowns: () => shutdowns
  }
}

/** The printer open on an https page, at its own address: the person chose it, and Muon3D is out of reach. */
async function overHttps (page: Page, account: Parameters<typeof useAllRoutes>[1]): Promise<Warm> {
  await useAllRoutes(page, account)
  account.printers[0].online = false
  const open = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key' }
  await page.route(`${CONSOLE}/v1/links/nearby`, route => route.fulfill({
    json: { printers: [{ printer_id: ROUTE_PRINTER.id, name: ROUTE_PRINTER.name, model: 'M1', linked: true, local_addrs: [IP] }] }, headers: open
  }))
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await lna(page, 'granted', IP)
  const printer = await atItsAddress(page)
  await page.route(`http://localhost:${MOCK_PORT}/server/muon/identity`, route => route.fulfill({
    json: { name: ROUTE_PRINTER.name, display: ROUTE_PRINTER.name, endpoint_id: ROUTE_PRINTER.id, derived_name: 'boxwood', suffix: '367a' }, headers: open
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
  await muon3dOutOfReach(page)
  await page.goto(`${HOSTED}/`)
  await ready(page)
  await allowDirectHttp(page)
  await page.locator('article[data-tid^="printer-tile-"]').filter({ hasText: ROUTE_PRINTER.name }).first().getByRole('link', { name: `Open ${ROUTE_PRINTER.name}`, exact: true }).click()
  await expect(page.getByTestId('printer-opening-anyway')).toBeVisible({ timeout: 30_000 })
  await expectOnlyWho(page, { status: true })
  await page.getByTestId('printer-opening-anyway').click()
  await expect(page).toHaveURL(new RegExp(`^${HOSTED}/boxwood-367a`))
  await expect(page.getByTestId('printer-opening')).toHaveCount(0, { timeout: 30_000 })
  await page.evaluate(() => {
    history.pushState(null, '', '/boxwood-367a/system')
    dispatchEvent(new PopStateEvent('popstate'))
  })
  return printer
}

const run = (page: Page) => page.getByTestId('system-run-shutdown')

async function waitForCooling (page: Page) {
  await page.getByTestId('system-shutdown').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Shut down', exact: true }).click()
  await expect(run(page)).toHaveAttribute('data-phase', 'cooling')
}

/** As the page itself does when a printer has to be opened again: everything on its page is put together afresh. */
async function openAnew (page: Page) {
  const opened = await page.evaluate(async paths => {
    const [{ activateLocalPrinter }, { default: store }, { localSession }] = await Promise.all(paths.map(path => import(path)))
    const open = localSession.instance ?? store.getters['config/getCurrentInstance']
    return await activateLocalPrinter({ ...open }, open.endpointId)
  }, ['services/muon-cloud/activate.ts', 'store/index.ts', 'services/muon-cloud/local-session.ts'].map(file => `/src/${file}`))
  expect(opened).toBe(true)
  await expect(page.getByTestId('system-shutdown')).toBeVisible({ timeout: 30_000 })
}

for (const kind of ['http', 'https'] as const) {
  test.describe(`on a page over ${kind}`, () => {
    test.use({ signedIn: kind === 'https' })
    for (const [what, away, anew] of [['and comes straight back', 0, false], ['for a moment', 1_500, false], ['and the page opens the printer anew', 1_500, true]] as const) {
      test(`KAN-14142: the connection drops ${what} while it cools: nothing is sent, and the page says so`, async ({ page, account }) => {
        test.setTimeout(90_000)
        const printer = kind === 'https' ? await overHttps(page, account) : await overHttp(page)
        await waitForCooling(page)
        const opens = printer.opens()
        await printer.drop(away)
        await expect.poll(() => printer.opens(), { timeout: 45_000 }).toBeGreaterThan(opens)
        if (anew) await openAnew(page)
        printer.coolDown()
        await page.waitForTimeout(5_000)
        expect(printer.shutdowns()).toBe(0)
        await expect(run(page)).toContainText('Not switched off')
      })
    }
  })
}

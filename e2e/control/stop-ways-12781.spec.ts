/**
 * KAN-12781: the emergency stop on a printer's own page also goes to the addresses listed nearby for that printer, and a
 * stop pressed while the last printer's open broke off halfway still goes to that printer.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { ROUTE_PRINTER, useAllRoutes } from '../fakes/routes'
import { MOCK_PORT } from '../ports'
import { PRESETS, usePrinter } from './printer'
import { pressStop, headerStop } from './stop-press'

test.use({ serviceWorkers: 'block' })

const HERE = `http://localhost:${MOCK_PORT}`
const NEW_ADDRESS = '192.168.1.44'
/** The id the mock printer gives at its own address. */
const ID = 'mockendpointboxwood367a'
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
const identity = (id: string) => ({ endpoint_id: id, name: 'Boxwood', display: 'Boxwood' })
const notice = (page: Page) => page.getByTestId('stop-notice')

/** The printer's page at an address that has since gone dead, and a newer one listed nearby where `answersAs` is. */
async function moved (page: Page, open: (path: string) => Promise<void>, answersAs: string) {
  const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  const sent: string[] = []
  // Listed only from the press on: no page has read this address before it.
  let listed = false
  await page.route('**/v1/links/nearby', route => route.fulfill({
    headers: CORS,
    json: { printers: listed ? [{ printer_id: ID, name: 'Boxwood', model: 'M1', linked: false, access: 'open', local_addrs: [NEW_ADDRESS] }] : [] }
  }))
  await page.route(`http://${NEW_ADDRESS}/**`, route => {
    const path = new URL(route.request().url()).pathname
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    if (path === '/server/muon/identity') return route.fulfill({ json: identity(answersAs), headers: CORS })
    if (path !== '/printer/emergency_stop') return route.abort()
    sent.push(path)
    return route.fulfill({ json: { result: 'ok' }, headers: CORS })
  })
  await open('/wifi')
  await expect(headerStop(page)).toBeEnabled()
  // Which printer it is, as Control has learned it.
  await expect.poll(() => page.evaluate(async () => {
    const { stopRoutes } = await import(/* @vite-ignore */ ['', 'src', 'services', 'control', 'stop-ways.ts'].join('/'))
    return stopRoutes.connected().id?.toLowerCase() ?? null
  })).toBe(ID)
  await page.route(`${HERE}/**`, route => route.abort('connectionrefused'))
  await printer.offline()
  listed = true
  return sent
}

test('the page\'s own address is dead: the stop reaches the printer at the one listed now', async ({ page, open }) => {
  const sent = await moved(page, open, ID)
  await pressStop(page)
  await expect(notice(page)).toContainText('stopped.')
  expect(sent.length).toBeGreaterThan(0)
})

test('another printer at the listed address is never sent the stop', async ({ page, open }) => {
  const sent = await moved(page, open, 'e5'.repeat(32))
  await pressStop(page)
  await expect(notice(page)).toContainText("Boxwood's stop is not confirmed.", { timeout: 10_000 })
  await expect(notice(page)).toContainText('will not be sent later', { timeout: 10_000 })
  expect(sent).toEqual([])
})

test.describe('the last printer\'s open breaks off halfway', () => {
  test.use({ signedIn: true })

  /** Muon3D's client: it connects and answers requests, but the printer's socket never opens. */
  const halfway = `export default async function init () {}
    class Printer {
      printerId () { return '${ROUTE_PRINTER.id}' }
      comparison () { return 'E2E' }
      async fetch (method, path) {
        if (path.startsWith('/printer/emergency_stop')) window.__stops = (window.__stops || 0) + 1
        const result = path.startsWith('/server/database') ? '{"result":{"value":{}}}' : '{"result":"ok"}'
        return { status: 200, headers: ['content-type', 'application/json'], body: new TextEncoder().encode(result) }
      }
      async openWebSocket () { window.__broke = true; throw new Error('the connection was lost') }
      close () {}
    }
    class Endpoint {
      endpointId () { return 'e2e' }
      secretKey () { return new Uint8Array(32).fill(7) }
      pinBluetooth () {}
      async connect () { return new Printer() }
      async close () {}
    }
    export const MuonEndpoint = { async create () { return new Endpoint() } }`

  test('a stop pressed on the printers page goes to that printer', async ({ page, account }) => {
    await useAllRoutes(page, account)
    await page.route(/muon_link_web\.js(\?.*)?$/, route => route.fulfill({ contentType: 'text/javascript', body: halfway }))
    await page.goto('/')
    await ready(page)
    await expect(page.getByText(ROUTE_PRINTER.name.split(' ')[0]).first()).toBeVisible()
    await page.evaluate(async id => {
      const { activateCloudPrinter } = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'activate.ts'].join('/'))
      await activateCloudPrinter(id).catch(() => {})
    }, ROUTE_PRINTER.id)
    await expect.poll(() => page.evaluate(() => (window as any).__broke === true)).toBe(true)
    expect(new URL(page.url()).pathname).toBe('/')
    // As the Ctrl+Shift+E key and the command bar press it.
    await page.evaluate(async () => {
      const { emergencyStop } = await import(/* @vite-ignore */ ['', 'src', 'services', 'control', 'emergency-stop.ts'].join('/'))
      const app = (document.querySelector('.v-application') as any).__vue__
      emergencyStop(app)
    })
    await expect(notice(page)).toContainText(`${ROUTE_PRINTER.name} stopped.`)
    expect(await page.evaluate(() => (window as any).__stops)).toBeGreaterThan(0)
  })
})

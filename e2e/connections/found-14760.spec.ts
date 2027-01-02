/** KAN-14760: signed out, setup and updating follow what the printer says about itself. */
import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { VITE_PORT } from '../ports'
import { CONSOLE } from '../fakes/console'
import { PRESETS, usePrinter } from '../control/printer'
import { PRINTER } from './printer'

test.use({ signedIn: false, serviceWorkers: 'block' })

const hosted = 'https://control.muon3d.com'
const fresh = 'cd'.repeat(32)
const secure = 'b'.repeat(20) + '.muonlan.net'
const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }

/**
 * Everything but a read of the chosen printer. A preflight is kept with the method it asks for, so a tried write is seen
 * even where the 404 below stops it at the preflight: only 'OPTIONS GET' passes, and one that names no method does not.
 */
const written = (asked: string[]) => asked.filter(one => one !== 'GET ' + secure && one !== 'OPTIONS GET ' + secure)

async function network (page: Page, mismatch = false) {
  const setup: string[] = []
  await page.addInitScript(({ id, name, address }) => {
    // Without Bluetooth the page looks on this network; with it, the browser's chooser comes first (setup-code-13103.spec.ts).
    Object.defineProperty(navigator, 'bluetooth', { configurable: true, value: undefined })
    localStorage.setItem('appInstances', JSON.stringify([{ name, active: false, endpointId: id, apiUrl: 'http://' + address, socketUrl: 'ws://' + address + '/websocket' }]))
    // The list is allowed to read identities in this scene. All printer requests stay on HTTPS.
    const query = navigator.permissions.query.bind(navigator.permissions)
    navigator.permissions.query = d => String(d.name) === 'local-network-access' ? Promise.resolve({ state: 'granted' } as PermissionStatus) : query(d)
  }, PRINTER)
  await page.route(hosted + '/**', async route => {
    const url = new URL(route.request().url())
    const host = 'localhost:' + VITE_PORT
    const response = await route.fetch({ url: 'http://' + host + url.pathname + url.search, headers: { ...route.request().headers(), host } })
    if (url.pathname !== '/config.json') return route.fulfill({ response })
    return route.fulfill({ response, json: { ...await response.json(), blacklist: [url.hostname, 'localhost', '127.0.0.1'], endpoints: [] } })
  })
  for (const base of [hosted, CONSOLE]) {
    await page.route(base + '/v1/links/nearby', route => route.fulfill({
      headers,
      json: {
        printers: [
          { printer_id: PRINTER.id, name: PRINTER.name, model: 'M1', linked: false, secure_name: PRINTER.secure, local_addrs: [PRINTER.address] },
          { printer_id: fresh, name: 'New M1', model: 'M1', linked: false, secure_name: secure, local_addrs: [] }
        ]
      }
    }))
  }
  await page.route('https://nearby6.muon3d.com/**', route => route.fulfill({ headers, json: { printers: [] } }))
  for (const host of [secure, PRINTER.secure]) {
    await page.routeWebSocket('wss://' + host + '/**', ws => ws.close())
    await page.route('https://' + host + '/**', route => {
      const path = new URL(route.request().url()).pathname
      if (path === '/server/muon/identity') {
        return route.fulfill({
          headers,
          json: {
            result: {
              endpoint_id: host === secure && !mismatch ? fresh : PRINTER.id,
              setup: host === secure ? 'new' : 'complete',
              suffix: host === secure ? 'cdcd' : '80ed'
            }
          }
        })
      }
      if (path.startsWith('/server/muon/setup')) {
        const request = route.request()
        const asks = request.method() === 'OPTIONS' ? ' ' + (request.headers()['access-control-request-method'] ?? '(no method)').toUpperCase() : ''
        setup.push(request.method() + asks + ' ' + host)
      }
      return route.fulfill({ status: 404, headers, json: {} })
    })
  }
  return setup
}

// An open, unlinked saved printer is not necessarily new. Home must put the action on the correct card.
test('KAN-14760: just the new printer offers setup and its card starts that printer', async ({ page }) => {
  const setup = await network(page)
  await page.goto(hosted + '/?view=cards')
  await expect(page.getByRole('link', { name: 'Open ' + PRINTER.name }).first()).toBeVisible()
  const start = page.getByRole('button', { name: 'Set up', exact: true })
  await expect(start).toHaveCount(1)
  await start.click()
  await expect(page).toHaveURL(hosted + '/setup/find?p=' + fresh)
  await page.getByRole('button', { name: 'Set up in this browser', exact: true }).click()
  // The card chose this printer, by its full id.
  const confirm = page.getByRole('button', { name: "It's already on your network: go on", exact: true })
  await expect(confirm).toBeVisible()
  await expect(page.getByTestId('setup-own-wifi-name')).toContainText('ends with cdcd')
  expect(setup).toEqual([])
  await confirm.click()
  // The finder hands over, zero set-up requests from it.
  await expect(page).toHaveURL(hosted + '/printers/new/cdcd?p=' + fresh)
  await expect(page.getByTestId('new-printer-intro')).toBeVisible()
  // Its set-up page may read the chosen printer's state. It writes nothing.
  expect(written(setup)).toEqual([])
})

// A generic link must not run the printer-served client against the hosted site or pick a saved device.
for (const width of [390, 1280]) {
  test(`KAN-14760: Set up here waits for a named choice at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    const setup = await network(page)
    await page.goto(hosted + '/setup')
    await page.getByRole('button', { name: 'Set up in this browser', exact: true }).click()
    await expect(page).toHaveURL(hosted + '/setup')
    const confirm = page.getByRole('button', { name: 'M1 · CDCD is on your network: go on', exact: true })
    await expect(confirm).toBeVisible()
    await expect(page.getByTestId('setup-find-walk')).toHaveCount(0)
    expect(setup).toEqual([])
    await confirm.click()
    await expect(page).toHaveURL(hosted + '/printers/new/cdcd?p=' + fresh)
    await expect(page.getByTestId('new-printer-intro')).toBeVisible()
    expect(written(setup)).toEqual([])
  })
}

// A lookup hint does not identify the device at the name. Even its first setup read must be withheld.
test('KAN-14760: the QR link never starts setup on a mismatched printer', async ({ page }) => {
  const setup = await network(page, true)
  await page.goto(hosted + '/new?p=' + fresh.slice(0, 16))
  const answered = page.waitForResponse('https://' + secure + '/server/muon/identity')
  await page.getByRole('button', { name: 'Set up in this browser', exact: true }).click()
  await answered
  await expect(page.getByTestId('setup-own-wifi-name')).toContainText('Join the network that starts with Muon-')
  await page.waitForTimeout(500)
  await expect(page.getByTestId('setup-network')).toHaveCount(0)
  await expect(page.getByTestId('setup-own-wifi-name')).not.toContainText('ends with')
  await expect(page).toHaveURL(hosted + '/setup?p=' + fresh.slice(0, 16))
  expect(setup).toEqual([])
})

// Only an installed version can establish the refusal. A missing version keeps the existing offer.
for (const affected of [true, false]) {
  test(`KAN-14760: update recovery follows the reported version, affected ${affected}`, async ({ page, open }) => {
    const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    const installs: string[] = []
    await page.route('**/server/aux/update/install', route => {
      installs.push(route.request().method())
      return route.abort()
    })
    // KAN-14835: verify the flashed build and its first fixed successor.
    const build = affected ? '20261222154140-fcf0151' : '20261224012020-9eab958'
    await page.route('**/server/aux/update/status', route => route.fulfill({
      json: {
        state: 'idle', current_version: build, target_version: '2', update_available: true
      }
    }))
    await open('/settings#versions')
    if (affected) {
      const note = page.getByTestId('software-recovery')
      await expect(note).toContainText(build)
      await expect(note).toContainText('may')
      await expect(note).toContainText(/USB stick.*help/)
      await expect(page.getByTestId('software-install')).toHaveCount(0)
      await expect(page.getByTestId('software-restart')).toHaveCount(0)
      await page.getByTestId('software-try-anyway').click()
      await expect(page.getByTestId('software-install')).toBeVisible()
    } else {
      await expect(page.getByTestId('software-install')).toBeVisible()
      await expect(page.getByTestId('software-recovery')).toHaveCount(0)
    }
    expect(installs).toEqual([])
    expect(printer.called('machine.update.client')).toEqual([])
  })
}

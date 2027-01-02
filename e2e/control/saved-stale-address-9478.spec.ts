/**
 * KAN-9478 (Jack, 9 Dec): Newt (not on the account, on the same Wi-Fi) read "Can't reach Newt" on control.muon3d.com
 * while a fresh browser opened it. The difference was a stale SAVED entry: Newt saved earlier at an old http address.
 * The service's nearby list holds the fresher one, its secure name, and it must win:
 *
 * - from the printer's own page address (a reload, a deep link) it opens in place over the secure name;
 * - from the list it opens over the secure name too, and the saved entry moves to that address;
 * - the https page never asks for an http:// address; a stale entry never hides the printers beside this browser;
 * - Remove works on the stale entry although it is the active one.
 *
 * Desktop and phone both run it.
 */
import { readFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { test, expect, ready, goToAllPrinters } from '../fixtures'
import { cacheModules, fetchHosted, isModule } from '../module-cache'
import { CONSOLE } from '../fakes/console'
import { addressMode } from './address-fallback'
import { lna } from '../fakes/lna'
import { securePrinter } from '../fakes/secure-printer'
import { useAllRoutes } from '../fakes/routes'
import { MOCK_PORT, VITE_PORT } from '../ports'

test.use({ serviceWorkers: 'block', signedIn: true })

const HOSTED = 'https://control.e2e.test'
const MOCK = `http://localhost:${MOCK_PORT}`
const NEWT = { id: 'ead9ead9'.repeat(8), name: 'Newt ead9', secure: 'zjojhyrfupejxhzzjsuw.muonlan.net', ip: '192.168.137.44' }
const CUTTER = { id: 'c0c0c0c0'.repeat(8), name: 'Cutter 1a2b', secure: 'cpnngvuest5qby2jfysw.muonlan.net', ip: '192.168.137.101' }
const BRADAWL = { id: 'b0b0b0b0'.repeat(8), name: 'Bradawl 3c4d', secure: 'bradawlbradawlbradawl.muonlan.net', ip: '192.168.137.102' }
const STALE = '10.9.9.9'

async function hostedPage (page: Page) {
  await cacheModules(page.context(), `http://localhost:${VITE_PORT}`, HOSTED)
  await page.route(`${HOSTED}/**`, async route => {
    const url = new URL(route.request().url())
    if (url.pathname !== '/config.json') {
      if (isModule(url.pathname + url.search)) return route.fallback()
      try {
        const response = await fetchHosted(route, `http://localhost:${VITE_PORT}${url.pathname}${url.search}`)
        return await route.fulfill({ response })
      } catch {
        return route.abort().catch(() => {})
      }
    }
    const config = JSON.parse(readFileSync(new URL('../../public/config.json', import.meta.url), 'utf8'))
    config.blacklist = [...(config.blacklist ?? []), 'localhost', '127.0.0.1']
    config.endpoints = [MOCK]
    return route.fulfill({ json: config })
  })
}

async function start (page: Page, account: Parameters<typeof useAllRoutes>[1], path: string, nearbyDelayMs = 0) {
  const access = await addressMode(page)
  await lna(page, access, NEWT.ip)
  await useAllRoutes(page, account, { bluetooth: access !== 'native' })
  // Every http address on the private networks is refused, and counted: the https page must not ask for one.
  const httpAsks: string[] = []
  await page.route(/^http:\/\/(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|[a-z0-9-]+\.local[/:])/i, route => {
    httpAsks.push(route.request().url())
    return route.abort('connectionrefused')
  })
  await securePrinter(page, { host: NEWT.secure, endpointId: NEWT.id, name: NEWT.name, webcams: [], address: NEWT.ip })
  await page.route(`${CONSOLE}/v1/links/nearby`, async route => {
    // A slow service: the answer comes after the page has started to open the printer.
    if (nearbyDelayMs) await new Promise(resolve => setTimeout(resolve, nearbyDelayMs))
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key' },
      body: JSON.stringify({
        printers: [
          { printer_id: NEWT.id, name: NEWT.name, model: 'M1', linked: false, local_addrs: [NEWT.ip], secure_name: NEWT.secure },
          { printer_id: CUTTER.id, name: CUTTER.name, model: 'M1', linked: false, local_addrs: [CUTTER.ip], secure_name: CUTTER.secure },
          { printer_id: BRADAWL.id, name: BRADAWL.name, model: 'M1', linked: true, local_addrs: [BRADAWL.ip], secure_name: BRADAWL.secure }
        ]
      })
    })
  })
  // Jack's old state: Newt saved at an old http address, the active instance, and it never connects.
  await page.addInitScript(([id, name, stale]) => {
    localStorage.setItem('appInstances', JSON.stringify([{
      name, apiUrl: `http://${stale}`, socketUrl: `ws://${stale}/websocket`, active: true, endpointId: id, mdnsHost: 'muon-newt-ead9.local'
    }]))
  }, [NEWT.id, NEWT.name, STALE])
  await hostedPage(page)
  await page.goto(`${HOSTED}${path}`)
  await ready(page)
  return httpAsks
}

async function onSecureName (page: Page) {
  await expect.poll(() => page.evaluate(async () => {
    const { default: store } = await import(/* @vite-ignore */ ['', 'src', 'store', 'index.ts'].join('/'))
    const st = store.state as any
    return `${st.config.apiUrl}|${st.socket.open && st.socket.ready}`
  }), { timeout: 30_000 }).toBe(`https://${NEWT.secure}|true`)
}

const savedUrls = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem('appInstances') ?? '[]') as Array<{ apiUrl: string }>).map(i => i.apiUrl))

test.describe('A saved printer with a stale address (KAN-9478)', () => {
  test('its own page address connects in place over the nearby secure name, not "Can\'t reach"', async ({ page, account }) => {
    const httpAsks = await start(page, account, '/newt-ead9')
    await onSecureName(page)
    await expect(page.getByText("Can't reach", { exact: false })).toHaveCount(0)
    expect(httpAsks).toEqual([])
    expect(await savedUrls(page)).toEqual([`https://${NEWT.secure}`])
  })

  test('a slow service (nearby list after 3 s): the deep link still connects over the secure name', async ({ page, account }) => {
    const httpAsks = await start(page, account, '/newt-ead9', 3000)
    await onSecureName(page)
    expect(httpAsks).toEqual([])
  })

  test('from the list, Open uses the secure name, and Cutter and Bradawl are listed beside it', async ({ page, account }) => {
    const httpAsks = await start(page, account, '/')
    await goToAllPrinters(page)
    await expect(page.getByText(CUTTER.name, { exact: false }).first()).toBeVisible()
    await expect(page.getByText(BRADAWL.name, { exact: false }).first()).toBeVisible()
    await expect(page.locator('.tile').filter({ hasText: 'Newt' }).first()).toBeVisible()
    await page.locator('.tile').filter({ hasText: 'Newt' }).first().click()
    await onSecureName(page)
    expect(httpAsks).toEqual([])
    expect(await savedUrls(page)).not.toContain(`http://${STALE}`)
  })

  test('Remove works on the stale entry although it is the active one', async ({ page, account }) => {
    await start(page, account, '/')
    await goToAllPrinters(page)
    await page.getByRole('button', { name: `Options for ${NEWT.name}`, exact: true }).first().click()
    const remove = page.locator('.v-list-item').getByText('Remove', { exact: true })
    await expect(remove).toBeVisible()
    await remove.click()
    await expect(page.getByText(`Remove ${NEWT.name}?`)).toBeVisible()
    await page.getByRole('button', { name: 'Remove', exact: true }).click()
    await expect.poll(() => savedUrls(page)).not.toContain(`http://${STALE}`)
  })
})

/**
 * I-879 / KAN-9190 (decision D-270): connecting locally to a printer that is linked to nobody offers, once and without
 * blocking anything, to link it.
 *
 * - After the local connect, a dismissible line "Link this printer to your account" with Link and Not now.
 * - Link opens the code entry for that printer.
 * - Not now hides it for that printer in this browser, and it stays hidden after a reload.
 *
 * The page is served at an https origin the way connect-local-same-tab.spec.ts does; the printer's secure origin is
 * a stub that answers, and the service's nearby list says explicitly that nobody has linked it.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { CONSOLE } from '../fakes/console'
import { lna } from '../fakes/lna'
import { useAllRoutes } from '../fakes/routes'
import { MOCK_PORT, VITE_PORT } from '../ports'

test.use({ serviceWorkers: 'block', signedIn: true })

const HOSTED = 'https://control.e2e.test'
const SECURE = 'abcdefghijklmnopqrst.muonlan.net'
const SLOE = { id: '8f21abcd'.repeat(8), name: 'Sloe b26d' }
const item = (page: Page, name: string) => page.locator('.v-list-item').getByText(name, { exact: true })
const offer = (page: Page) => page.getByTestId('link-offer')

async function hostedPage (page: Page) {
  await page.route(`${HOSTED}/**`, async route => {
    const url = new URL(route.request().url())
    const response = await route.fetch({ url: `http://localhost:${VITE_PORT}${url.pathname}${url.search}` })
    if (url.pathname !== '/config.json') return route.fulfill({ response })
    const config = await response.json()
    config.blacklist = [...(config.blacklist ?? []), 'localhost', '127.0.0.1']
    config.endpoints = [`http://localhost:${MOCK_PORT}`]
    return route.fulfill({ response, json: config })
  })
}

async function start (page: Page, account: Parameters<typeof useAllRoutes>[1]) {
  await lna(page, 'unsupported')
  await useAllRoutes(page, account)
  await page.addInitScript(([id, name]) => {
    localStorage.setItem('appInstances', JSON.stringify([{
      name, apiUrl: 'http://muon-sloe-b26d.local', socketUrl: 'ws://muon-sloe-b26d.local/websocket', active: false, endpointId: id, mdnsHost: 'muon-sloe-b26d.local'
    }]))
  }, [SLOE.id, SLOE.name])
  await page.route(`${CONSOLE}/v1/links/nearby`, route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key' },
    body: JSON.stringify({ printers: [{ printer_id: SLOE.id, name: SLOE.name, model: 'M1', linked: false, local_addrs: ['192.168.1.78'], secure_name: SECURE }] })
  }))
  await page.route(/^https:\/\/[a-z2-7]{20}\.muonlan\.net\/.*/, route => {
    if (new URL(route.request().url()).pathname === '/server/info') {
      return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"result":{"klippy_state":"ready"}}' })
    }
    return route.abort('connectionrefused')
  })
  await page.route(`http://localhost:${MOCK_PORT}/server/muon/identity`, route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*' },
    body: JSON.stringify({ name: 'Sloe', display: SLOE.name, derived_name: 'sloe', suffix: 'b26d', endpoint_id: SLOE.id })
  }))
  await hostedPage(page)
  await page.goto(`${HOSTED}/`)
  await ready(page)
}

async function recordLinkStart (page: Page) {
  const asked: string[] = []
  await page.route(`${CONSOLE}/v1/links/start`, route => {
    asked.push(JSON.parse(route.request().postData() ?? '{}').printer_id)
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key' },
      body: '{"ok":true}'
    })
  })
  return asked
}

async function connectLocally (page: Page) {
  await page.getByRole('button', { name: `Options for ${SLOE.name}`, exact: true }).first().click()
  await item(page, 'Connect locally').click()
}

test.describe('Offer to link after a local connect', () => {
  test('connect, the line appears, Link opens the code entry for that printer', async ({ page, account }) => {
    const asked = await recordLinkStart(page)
    await start(page, account)
    await expect(offer(page)).toHaveCount(0)
    await connectLocally(page)
    await expect(offer(page)).toBeVisible()
    await expect(offer(page)).toContainText('Link this printer to your account')
    await page.getByTestId('link-offer-link').click()
    await expect(page.getByText('Link a printer to your account', { exact: true })).toBeVisible()
    // It asks the right printer (Sloe) for a code, not just any.
    await expect.poll(() => asked).toEqual([SLOE.id])
  })

  test('Not now hides it for this printer, and it stays hidden after a reload', async ({ page, account }) => {
    await start(page, account)
    await connectLocally(page)
    await expect(offer(page)).toBeVisible()
    await page.getByTestId('link-offer-later').click()
    await expect(offer(page)).toHaveCount(0)
    await page.reload()
    await ready(page)
    await connectLocally(page)
    await expect(page.getByRole('button', { name: `Options for ${SLOE.name}`, exact: true }).first()).toBeVisible()
    await expect(offer(page)).toHaveCount(0)
  })
})

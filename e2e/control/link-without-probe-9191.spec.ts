/**
 * I-880 / KAN-9191: the row menu's link action (now "Link printer", KAN-12457; then "Link to my account") said "Not found on this network" for a printer that Connect locally reaches.
 *
 * On the hosted page there is no LAN probe, so a saved printer has no probe host. The service's nearby list still
 * puts it beside this browser, and Link now resolves it the way Connect locally does: enabled, and it opens the
 * code entry.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { CONSOLE } from '../fakes/console'
import { lna } from '../fakes/lna'
import { useAllRoutes } from '../fakes/routes'
import { MOCK_PORT, VITE_PORT } from '../ports'

test.use({ serviceWorkers: 'block', signedIn: true })

const HOSTED = 'https://control.e2e.test'
const SLOE = { id: '8f21abcd'.repeat(8), name: 'Sloe b26d' }
const item = (page: Page, name: string) => page.locator('.v-list-item').getByText(name, { exact: true })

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

async function nearby (page: Page, addrs: string[]) {
  await page.route(`${CONSOLE}/v1/links/nearby`, route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key' },
    body: JSON.stringify({ printers: [{ printer_id: SLOE.id, name: SLOE.name, model: 'M1', linked: false, local_addrs: addrs }] })
  }))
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

async function start (page: Page, account: Parameters<typeof useAllRoutes>[1], addrs: string[]) {
  await lna(page, 'unsupported')
  await useAllRoutes(page, account)
  await page.addInitScript(([id, name]) => {
    localStorage.setItem('appInstances', JSON.stringify([{
      name, apiUrl: 'http://muon-sloe-b26d.local', socketUrl: 'ws://muon-sloe-b26d.local/websocket', active: false, endpointId: id, mdnsHost: 'muon-sloe-b26d.local'
    }]))
  }, [SLOE.id, SLOE.name])
  await nearby(page, addrs)
  await hostedPage(page)
  await page.goto(`${HOSTED}/`)
  await ready(page)
  await page.getByRole('button', { name: `Options for ${SLOE.name}`, exact: true }).first().click()
}

test.describe('Link to my account without a probe host', () => {
  test('the nearby list has the printer: Link is enabled and opens the code entry', async ({ page, account }) => {
    const asked = await recordLinkStart(page)
    await start(page, account, ['192.168.1.78'])
    const link = page.locator('.v-list-item', { hasText: 'Link printer' })
    await expect(link).not.toContainText('Not found on this network')
    await expect(link).not.toHaveClass(/v-list-item--disabled/)
    await item(page, 'Link printer').click()
    await expect(page.getByText('Link a printer to your account', { exact: true })).toBeVisible()
    await expect(page.getByText("Or enter the code on the printer's screen")).toBeVisible()
    // It asks the right printer (Sloe) for a code.
    await expect.poll(() => asked).toEqual([SLOE.id])
  })
})

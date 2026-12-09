/**
 * KAN-9445: a printer whose status never arrives (no status row, no LAN record, no socket) read
 * "Connecting" for ever on the printers list. It now ends in "Not reachable" after CONNECTING_LIMIT_MS (20 s).
 */
import { test, expect, ready } from '../fixtures'
import { CONSOLE } from '../fakes/console'

test.describe('Connecting is bounded (KAN-9445)', () => {
  test.use({ signedIn: true })

  test('a cloud printer with no status reads Connecting, then Not reachable after the limit', async ({ page }) => {
    const now = Math.floor(Date.now() / 1000)
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key', 'access-control-allow-methods': '*' }
    await page.route('**/config.json', async route => {
      const response = await route.fetch()
      const config = await response.json()
      config.blacklist = [...(config.blacklist ?? []), 'localhost', '127.0.0.1']
      config.endpoints = []
      await route.fulfill({ response, json: config })
    })
    await page.route(`${CONSOLE}/v1/printers`, route => route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers,
      body: JSON.stringify({ printers: [{ id: 'p-newt', name: 'Newt', model: 'M1', version: '1.0.0', linked_at: 1_700_000_000, last_seen: now, online: true, online_since: 1_700_000_000, role: 'operator' }] })
    }))
    await page.route(`${CONSOLE}/v1/fleet/layout`, route => route.request().method() === 'OPTIONS'
      ? route.fulfill({ status: 204, headers })
      : route.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify({ layout: { groups: [] } }) }))
    await page.clock.install()
    await page.goto('/')
    await ready(page)

    const tile = page.getByTestId('printer-tile-cloud:p-newt')
    await expect(tile).toBeVisible()
    await expect(tile).toContainText('Connecting')
    await expect(tile).not.toContainText('Not reachable')

    await page.clock.runFor(10_000)
    await expect(tile).toContainText('Connecting')

    await page.clock.runFor(12_000)
    await expect(tile).toContainText('Not reachable')
    await expect(tile).not.toContainText('Connecting')
  })
})

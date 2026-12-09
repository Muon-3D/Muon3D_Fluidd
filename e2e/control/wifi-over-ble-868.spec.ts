/**
 * KAN-2767 (I-868): Wi-Fi and hotspot changes over Bluetooth on an Open printer.
 *
 * Product rule: printers are OPEN by default, so anyone connected over Bluetooth
 * (even signed out) can change Wi-Fi and hotspot settings through muon-link's
 * `/muon-link/network/*` routes (never `/server/aux/`), unless the owner locked
 * the printer down.
 *
 * Covers the signed-out Open-printer Bluetooth path (`e2e/fakes/blePair.ts`) plus
 * the concrete refusals fixed in KAN-2767:
 * - Forgetting a saved SSID containing `'`, `(`, `)` sends RFC 3986 percent-encoding
 *   that muon-link's `aux_query()` accepts (previously 400).
 * - Renaming an already-open hotspot (`security_enabled: false`) sends
 *   `POST /muon-link/network/hotspot/change` instead of refusing as panel-only.
 * - Typing and then clearing the password box on a secured hotspot keeps security
 *   enabled and still renames through `/hotspot/change`.
 * - A `404 {"error":"not_found"}` from muon-link shows the plain-language route
 *   notice instead of stalling on "Reading the hotspot's settings…".
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { OPEN_PRINTER, pairEvents, setPairingGate, useNearbyPrinters } from '../fakes/blePair'

test.use({ signedIn: false, serviceWorkers: 'block' })

async function openWifiOverBluetooth (
  page: Page,
  options: { hotspot?: { ssid: string, security_enabled: boolean }, mode?: 'ok' | 'not_found' } = {}
) {
  await useNearbyPrinters(page, OPEN_PRINTER, { advertise: true })
  if (options.hotspot || options.mode) {
    await page.addInitScript(opts => {
      const s = (window as any).__e2ePair
      if (!s?.network) return
      if (opts.hotspot) s.network.hotspot = opts.hotspot
      if (opts.mode) s.network.mode = opts.mode
    }, options)
  }
  await page.goto('/')
  await ready(page)
  await page.getByRole('button', { name: 'Use Bluetooth (Nearby)' }).click()
  await setPairingGate(page, true)
  await expect(page.getByTestId('found-pair-bluetooth')).toBeVisible()
  await page.getByRole('button', { name: 'Pair over Bluetooth', exact: true }).click()
  await expect.poll(() => pairEvents(page), { timeout: 30_000 }).toContain(`connect ${OPEN_PRINTER.advertised}`)
  await expect(page).toHaveURL(/\/alder-6601(\/|$)/)

  await page.evaluate(async () => {
    const { default: router } = await import(/* @vite-ignore */ /* eslint-disable-line import/no-absolute-path */ '/src/router/index.ts')
    await router.push('/alder-6601/wifi')
  })
  await expect(page.getByTestId('wifi-box')).toBeVisible()
  await expect(page.getByText('Via Bluetooth').first()).toBeVisible({ timeout: 30_000 })
}

const bleNetwork = (page: Page) => page.evaluate(() => {
  const n = (window as any).__e2ePair.network
  return { calls: [...n.calls], connectBodies: [...n.connectBodies], hotspotBodies: [...n.hotspotBodies] }
})

test('signed out over Bluetooth on an Open printer: joins, disconnects, forgets an apostrophe SSID, and manages hotspot', async ({ page }) => {
  test.setTimeout(180_000)
  const aux: string[] = []
  page.on('request', r => { if (/\/server\/aux\/wifi\//.test(r.url())) aux.push(r.url()) })

  await openWifiOverBluetooth(page)
  const box = page.getByTestId('wifi-box')
  await expect(box.getByTestId('wifi-connected-name')).toHaveText('Workshop')

  // Join an open network.
  await box.getByTestId('wifi-networks').locator('[data-ssid="Cafe"]').getByRole('button', { name: 'Connect' }).click()
  await page.getByTestId('wifi-proceed').click()
  await expect.poll(async () => (await bleNetwork(page)).calls).toContain('POST /wifi/connect')
  expect((await bleNetwork(page)).connectBodies).toEqual([{ ssid: 'Cafe' }])

  // Disconnect from the current network.
  await box.getByTestId('wifi-disconnect').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Disconnect', exact: true }).click()
  await expect.poll(async () => (await bleNetwork(page)).calls).toContain('POST /wifi/disconnect')
  // The Disconnect confirmation closes (another dialog, e.g. the Wi-Fi panel itself, may stay open).
  await expect(page.getByRole('dialog').filter({ has: page.getByRole('button', { name: 'Disconnect', exact: true }) })).toHaveCount(0)

  // Forget an SSID with apostrophe and parentheses: RFC 3986 percent-encoded for muon-link.
  await box.getByTestId('wifi-networks').locator('[data-ssid="Jack\'s Wi-Fi (5G)"]').getByRole('button', { name: 'Forget' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Forget', exact: true }).click()
  await expect.poll(async () => (await bleNetwork(page)).calls).toContain('DELETE /wifi/forget?ssid=Jack%27s%20Wi-Fi%20%285G%29')

  // Turn the hotspot on and off.
  const card = page.getByTestId('hotspot-card')
  await expect(card.getByLabel('Name (SSID)')).toHaveValue('Muon-Alder')
  await page.getByTestId('hotspot-turn-on').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Proceed' }).click()
  await expect.poll(async () => (await bleNetwork(page)).calls).toContain('POST /hotspot/up')

  await page.getByTestId('hotspot-turn-off').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Proceed' }).click()
  await expect.poll(async () => (await bleNetwork(page)).calls).toContain('POST /hotspot/down')

  // Typing and clearing the password on a secured hotspot keeps security enabled and renames via /hotspot/change.
  await page.getByTestId('hotspot-edit').click()
  await card.getByLabel('Name (SSID)').fill('Muon-Alder-2')
  await card.getByLabel('Password', { exact: true }).fill('temporary-pw')
  await card.getByLabel('Password', { exact: true }).fill('')
  await page.getByTestId('hotspot-apply').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Proceed' }).click()
  await expect.poll(async () => (await bleNetwork(page)).hotspotBodies).toEqual([{ ssid: 'Muon-Alder-2' }])

  expect(aux).toEqual([])
})

test('over Bluetooth an already-open hotspot can be renamed through /hotspot/change', async ({ page }) => {
  test.setTimeout(180_000)
  await openWifiOverBluetooth(page, { hotspot: { ssid: 'Muon-Open', security_enabled: false } })
  const card = page.getByTestId('hotspot-card')
  await expect(card.getByLabel('Name (SSID)')).toHaveValue('Muon-Open')

  await page.getByTestId('hotspot-edit').click()
  await card.getByLabel('Name (SSID)').fill('Muon-Open-2')
  await page.getByTestId('hotspot-apply').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Proceed' }).click()

  await expect.poll(async () => (await bleNetwork(page)).hotspotBodies).toEqual([{ ssid: 'Muon-Open-2' }])
})

test('over Bluetooth a muon-link 404 not_found shows the route notice instead of stalling', async ({ page }) => {
  test.setTimeout(180_000)
  await openWifiOverBluetooth(page, { mode: 'not_found' })
  await expect(page.getByTestId('wifi-route-problem')).toContainText("can't change Wi-Fi over this connection yet")
  await expect(page.getByTestId('hotspot-route-problem')).toContainText("can't change the hotspot over this connection yet")
  await expect(page.getByText("Reading the hotspot's settings…")).toHaveCount(0)
})

/**
 * KAN-12957, what Jack and Harry saw on 23 December when they opened a printer over Bluetooth:
 *
 * - the first connection could not home, print or heat until they left and connected again, because the printer did not
 *   know yet whether it is open when it was asked. Rights now follow the printer in the open session, both ways, and
 *   until it has said, the page says it is checking;
 * - "Bring this computer closer" for a printer that another device was connected to;
 * - "muon-m1-maple-e5ca" for a printer called Maple;
 * - "Not connected" on the Wi-Fi page of a printer that was on Wi-Fi, before anything had been read.
 *
 * Nobody is signed in. The radio and the wasm client are faked at their edges (e2e/fakes/blePair.ts).
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { MAPLE, MAPLE_NEW, pairEvents, setPairingGate, useNearbyPrinters } from '../fakes/blePair'

test.use({ signedIn: false, serviceWorkers: 'block' })

const CHECKING = 'Checking what you can do here…'
type Fake = Record<string, any>
const fake = (page: Page, set: (s: Fake) => void) => page.evaluate(`(${set})(window.__e2ePair)`)
const go = (page: Page, to: string) => page.evaluate(async to => {
  const { default: router } = await import(/* @vite-ignore */ /* eslint-disable-line import/no-absolute-path */ '/src/router/index.ts')
  await router.push(to)
}, to)

/**
 * Opens Maple as a guest does: muon-link refuses it the Owner-only pairing read, so its level decides. Returns the
 * printer's address in Control.
 */
async function openMaple (page: Page, before: Fake): Promise<string> {
  await useNearbyPrinters(page, MAPLE, { advertise: true, ownerOnly: 'after-160' })
  await page.addInitScript(before => { const { network, ...rest } = before; Object.assign((window as any).__e2ePair, rest); Object.assign((window as any).__e2ePair.network, network ?? {}) }, before)
  await page.goto('/')
  await ready(page)
  await page.getByRole('button', { name: 'Look nearby' }).click()
  await setPairingGate(page, true)
  await expect(page.getByTestId('found-pair-bluetooth')).toBeVisible()
  await page.getByRole('button', { name: 'Pair over Bluetooth', exact: true }).click()
  await expect(page).toHaveURL(/maple-e5ca(\/|$)/, { timeout: 30_000 })
  await expect.poll(() => page.evaluate(async id => {
    const { remoteRouteLabel } = await import(/* @vite-ignore */ /* eslint-disable-line import/no-absolute-path */ '/src/services/muon-ble/link.ts')
    return remoteRouteLabel(id)
  }, MAPLE.id), { timeout: 30_000 }).toBe('Via Bluetooth')
  return `/${new URL(page.url()).pathname.split('/')[1]}`
}

const connects = async (page: Page) => (await pairEvents(page)).filter(e => e.startsWith('connect ')).length

test('a printer that does not know its level yet: checking, then every right, on the same connection', async ({ page }) => {
  const printer = await openMaple(page, { level: 'starting' })
  await go(page, `${printer}/jobs`)
  await expect(page.getByTestId('jobs-readonly')).toContainText(CHECKING)
  await expect(page.getByTestId('jobs-readonly')).not.toContainText("isn't taking commands")
  await go(page, `${printer}/control`)
  const locked = page.getByText(CHECKING)
  await expect(locked.first()).toBeVisible({ timeout: 30_000 })
  await expect(page.locator('body')).not.toContainText('Connect to a printer you can control first')
  // The emergency stop is never part of this.
  await expect(page.getByTestId('estop').first()).toBeEnabled()
  const before = await connects(page)

  await fake(page, s => { s.level = 0 })
  await expect(locked).toHaveCount(0, { timeout: 20_000 })
  await go(page, `${printer}/jobs`)
  await expect(page.getByTestId('jobs-upload')).toBeEnabled()
  expect(await connects(page)).toBe(before)
})

test('closing the printer takes the rights at once, opening it brings them back, with no reconnect', async ({ page }) => {
  const printer = await openMaple(page, { level: 0 })
  await go(page, `${printer}/jobs`)
  await expect(page.getByTestId('jobs-upload')).toBeEnabled({ timeout: 30_000 })
  const before = await connects(page)
  await fake(page, s => s.sayLevel(1))
  await expect(page.getByTestId('jobs-upload')).toBeDisabled()
  await fake(page, s => s.sayLevel(0))
  await expect(page.getByTestId('jobs-upload')).toBeEnabled()
  expect(await connects(page)).toBe(before)
})

test('a printer that hangs up because another device holds it: says so by its name, and not to come closer', async ({ page }) => {
  await useNearbyPrinters(page, MAPLE_NEW, { advertise: true })
  await page.addInitScript(() => { (window as any).__e2ePair.taken = true })
  await page.goto('/')
  await ready(page)
  await page.getByRole('button', { name: 'Look nearby' }).click()
  await page.getByTestId('found-set-up').click()
  const failed = page.getByTestId('setup-ble-failed')
  await expect(failed).toBeVisible({ timeout: 30_000 })
  await expect(failed).toContainText('The Bluetooth connection to Maple dropped')
  await expect(failed).toContainText('Another device may be connected to Maple')
  await expect(failed).not.toContainText('closer')
})

test('the Wi-Fi page says the network the printer is on while it still scans', async ({ page }) => {
  const printer = await openMaple(page, { level: 0, network: { scanning: true, saved: [{ name: 'Workshop', device: 'wlan0' }, { name: 'Cafe', device: null }] } })
  await go(page, `${printer}/wifi`)
  const box = page.getByTestId('wifi-box')
  await expect(box.getByTestId('wifi-connected-name')).toHaveText('Workshop')
  await expect(box.getByTestId('wifi-pill')).toHaveText('Online')
  await expect(box.getByTestId('wifi-list-state')).toContainText('Looking for networks…')
  await fake(page, s => { s.network.scanning = false; s.network.finishScan() })
  await expect(box.locator('[data-ssid="Cafe"]')).toBeVisible()
  await expect(box.getByTestId('wifi-connected-name')).toHaveText('Workshop')
})

test('a printer is called Maple, never by its Bluetooth name', async ({ page }) => {
  expect(await openMaple(page, { level: 0 })).toBe('/maple-e5ca')
  await expect(page.locator('body')).toContainText('Maple')
  await expect(page.locator('body')).not.toContainText(/muon-m1/i)
})

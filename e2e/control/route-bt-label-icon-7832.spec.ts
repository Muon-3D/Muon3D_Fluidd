/**
 * KAN-7832, KAN-7833, KAN-7834 (Jack, real-printer test, Newt over Bluetooth, live Control).
 *
 * - 7832: with Bluetooth as the held route, a link that is not up never says "Through Muon3D".
 * - 7833: connected over Bluetooth, the route icon is the Bluetooth one, not the cloud.
 *
 * The WASM and the radio are the managedBluetooth fake; Control's own route state, rail, title and menus do the rest.
 * The rail only exists on a wide screen, so the phone run checks the text and the quick commands' hint.
 */
import type { Page } from '@playwright/test'
import { test, expect, PRINTER } from '../fixtures'
import { MOCK_PORT } from '../ports'
import { usePrinter, PRESETS } from './printer'

test.use({ serviceWorkers: 'block' })

test.beforeEach(async ({ page, open }) => {
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await open('/system')
  await page.evaluate(async ({ port, prefix }) => {
    const fixture = await import(/* @vite-ignore */ '../../../../../../../../e2e/fakes/managedBluetooth.ts')
    ;(window as any).managedBle = await fixture.managedBluetooth(`http://localhost:${port}`, { operator: true })
    const { default: router } = await import(/* @vite-ignore */ '../../../../../../../../src/router/index.ts')
    await router.push(prefix)
  }, { port: MOCK_PORT, prefix: PRINTER })
  await expect.poll(() => page.evaluate(() => (window as any).managedBle.label())).toBe('Via Bluetooth')
})

const rail = (page: Page) => page.getByTestId('rail-route')
const subtitleHasRoute = (page: Page) => page.locator('body')

test('connected over Bluetooth, the route says Bluetooth and the icon is the Bluetooth one', async ({ page }) => {
  await expect(subtitleHasRoute(page)).not.toContainText('Through Muon3D')
  if (await rail(page).isVisible()) {
    await expect(rail(page)).toContainText('Via Bluetooth')
    await expect(rail(page).getByTestId('route-icon')).toHaveAttribute('data-route-icon', 'bluetooth')
  }
  // Over Bluetooth the SSID is unknown: no Wi-Fi line, and no address, under the route (KAN-9221).
  await expect(page.getByTestId('rail-wifi')).toHaveCount(0)
})

test('Bluetooth held but the link hung up: the route never says Muon3D, and the icon is not the cloud', async ({ page }) => {
  await page.evaluate(() => (window as any).managedBle.releaseLink())
  await expect(subtitleHasRoute(page)).not.toContainText('Through Muon3D')
  if (await rail(page).isVisible()) {
    await expect(rail(page)).toContainText('Bluetooth not connected')
    await expect(rail(page)).not.toContainText('Muon3D')
    await expect(rail(page).getByTestId('route-icon')).toHaveAttribute('data-route-icon', 'bluetooth')
  }
  expect(await page.evaluate(() => (window as any).managedBle.label())).toBe('Bluetooth not connected')
})

test('Bluetooth held and the link dropped: the route says so and never Muon3D', async ({ page }) => {
  await page.evaluate(() => (window as any).managedBle.dropRoute())
  await expect(subtitleHasRoute(page)).not.toContainText('Through Muon3D')
  if (await rail(page).isVisible()) {
    await expect(rail(page)).not.toContainText('Muon3D')
    await expect(rail(page).getByTestId('route-icon')).toHaveAttribute('data-route-icon', 'bluetooth')
  }
})

const WAITING = 'Bluetooth, waiting for the printer…'

/** The link is up and Bluetooth is held, but the printer has said nothing over the radio past the carrying window. */
async function linkUpButSilent (page: Page) {
  await page.evaluate(() => { (window as any).managedBle.silence.radio = true })
  // Past the carrying window the link is up with nothing carried (until the silent drop is called, 7 s later).
  await expect.poll(() => page.evaluate(() => (window as any).managedBle.label()), { timeout: 30_000 }).not.toBe('Via Bluetooth')
}

test('Bluetooth held, link up but silent: the route says it is waiting, with the Bluetooth icon, never Muon3D', async ({ page }) => {
  await linkUpButSilent(page)
  expect(await page.evaluate(() => (window as any).managedBle.label())).toBe(WAITING)
  await expect(page.locator('body')).not.toContainText('Through Muon3D')
  if (await rail(page).isVisible()) {
    await expect(rail(page)).toContainText(WAITING)
    await expect(rail(page).getByTestId('route-icon')).toHaveAttribute('data-route-icon', 'bluetooth')
  }
})

test('Bluetooth held, link hung up: the printer tile on Printers never says Muon3D or Remote', async ({ page }) => {
  await page.evaluate(() => (window as any).managedBle.releaseLink())
  await page.evaluate(async () => {
    const { default: router } = await import(/* @vite-ignore */ '../../../../../../../../src/router/index.ts')
    await router.push('/')
  })
  const tile = page.locator('article[data-tid^="printer-tile-"]').filter({ hasText: 'Boxwood' }).first()
  await expect(tile).toBeVisible({ timeout: 30_000 })
  await expect(tile).not.toContainText(/Muon3D|Remote/)
})

test('Bluetooth held, link up but silent, then the session ends: no relay-lost banner offers or names Muon3D', async ({ page }) => {
  await linkUpButSilent(page)
  await page.evaluate(() => (window as any).managedBle.cutSession())
  await page.waitForTimeout(8_000)
  await expect(page.getByTestId('route-lost-title')).toHaveCount(0)
  // The dropped sheet may still OFFER the cloud as a choice; nothing may claim the session is on it.
  const banner = page.getByTestId('bluetooth-fallback')
  if (await banner.count()) await expect(banner).not.toContainText(/using Muon3D|through Muon3D|relay/i)
})

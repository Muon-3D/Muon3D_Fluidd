/**
 * KAN-5974 (I-586), Jack at the bench 24 Nov: connect a printer over Bluetooth, go back to Printers, and Chrome says
 * it is paired while Control no longer recognises it. Once a printer is connected over Bluetooth in a session,
 * Control holds it as reachable until the link drops, and a click reconnects with no chooser.
 *
 * Radio faked (e2e/fakes/blePair.ts). Three steps: connected, then back to Printers (and a reload), still
 * recognised with no new chooser; then the link drops and Control stops saying it is connected.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { OPEN_PRINTER, setPairingGate, useNearbyPrinters } from '../fakes/blePair'

/** To Printers from the page: the title bar's link on a wide screen, the printer switch's list on a phone. */
async function allPrinters (page: Page) {
  const link = page.getByRole('banner').getByRole('link', { name: 'MUON3D Control, all printers', exact: true })
  if (await link.count()) await link.click()
  else {
    await page.getByTestId('printer-switch').click()
    await page.getByTestId('all-printers').click()
  }
}

const alder = (page: Page) => page.getByTestId('found-list').locator('.row').filter({ hasText: 'Alder' }).first()
const chooserAsks = (page: Page) => page.evaluate(() => (window as any).__bluetoothAsks.length)

/** Connects Alder over Bluetooth from a signed-out start; returns with its page open. */
async function connectAlder (page: Page) {
  await useNearbyPrinters(page, OPEN_PRINTER, { advertise: true })
  await page.goto('/')
  await ready(page)
  await page.getByRole('button', { name: 'Look nearby' }).click()
  await expect(page.getByTestId('found-pair-bluetooth')).toBeVisible()
  await setPairingGate(page, true)
  await page.getByRole('button', { name: 'Pair over Bluetooth', exact: true }).click()
  await expect(page).toHaveURL(/\/alder-6601(\/|$)/)
}

/** Nothing is saved, so Printers lists the one found over Bluetooth as a row under "Other printers". */
async function benchTile (page: Page) {
  const tile = alder(page)
  await expect(tile).toBeVisible({ timeout: 30_000 })
  await expect(tile).not.toContainText(/offline/i)
  return tile
}

test.use({ signedIn: false, serviceWorkers: 'block' })

test('a printer connected over Bluetooth is still recognised on Printers, held, and a click reconnects with no chooser', async ({ page }) => {
  await connectAlder(page)
  const asked = await chooserAsks(page)

  await allPrinters(page)
  await expect(page).toHaveURL(/\/$/)
  const tile = await benchTile(page)
  // Held: the link is up, so the tile says connected over Bluetooth, not a printer to pair.
  await expect(tile).toContainText(/Connected\W+Bluetooth/)
  await expect(tile).not.toContainText(/pair over bluetooth/i)

  await tile.getByRole('button', { name: 'Connect over Bluetooth' }).click()
  await expect(page).toHaveURL(/\/alder-6601(\/|$)/, { timeout: 30_000 })
  await expect(page.getByTestId('printer-opening')).toHaveCount(0, { timeout: 30_000 })
  expect(await chooserAsks(page)).toBe(asked)
})

test('after a reload the printer is still recognised from getDevices and reconnects with no chooser', async ({ page }) => {
  await connectAlder(page)
  const asked = await chooserAsks(page)
  expect(asked).toBeGreaterThan(0)

  await allPrinters(page)
  await expect(page).toHaveURL(/\/$/)
  // The printer no longer advertises: only Chrome's getDevices list can make the tile reachable after the reload.
  await page.evaluate(() => { (window as any).__e2ePair.advertising = false })
  await page.reload()
  await ready(page)
  const tile = await benchTile(page)
  // The count lives in sessionStorage, so it survives the reload: no chooser was opened to recognise it.
  expect(await chooserAsks(page)).toBe(asked)

  await tile.getByRole('button', { name: 'Connect over Bluetooth' }).click()
  await expect(page).toHaveURL(/\/alder-6601(\/|$)/, { timeout: 30_000 })
  await expect(page.getByTestId('printer-opening')).toHaveCount(0, { timeout: 30_000 })
  expect(await chooserAsks(page)).toBe(asked)
})

test('once the printer goes away (link drops, no advertising) the row no longer says connected, and no longer claims it is nearby once stale', async ({ page }) => {
  await connectAlder(page)
  await allPrinters(page)
  await expect(page).toHaveURL(/\/$/)
  const tile = await benchTile(page)

  await page.evaluate(() => (window as any).__e2ePair.goAway())
  await expect(tile).not.toContainText(/Connected\W+Bluetooth/, { timeout: 15_000 })
  // Nobody hears it any more: it is never claimed as connected or reachable over Bluetooth again.
  await page.waitForTimeout(35_000)
  await expect(alder(page)).not.toContainText(/Connected\W+Bluetooth|Nearby\W+Bluetooth/)
})

test('once the link drops the printer is no longer held as connected', async ({ page }) => {
  await connectAlder(page)
  await allPrinters(page)
  await expect(page).toHaveURL(/\/$/)
  const tile = await benchTile(page)
  await expect(tile).toContainText(/Connected\W+Bluetooth/)

  await page.evaluate(() => (window as any).__e2ePair.dropLink())
  await expect(tile).not.toContainText(/Connected\W+Bluetooth/, { timeout: 15_000 })
  await expect(tile).not.toContainText(/offline/i)
})

/**
 * KAN-14059: Control never sends a person to one printer's own address. Each state a failed open leaves behind is
 * looked through for a link to one, and nothing may leave the hosted page. muon3d.local, the page for every printer on
 * the network, is asked about and is a button, not a link.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { HOSTED, PRINTER, hostedControl, listed, standInPrinter } from './printer'

test.use({ serviceWorkers: 'block', signedIn: false })

/** A printer's numeric address, its own `.local` name, or its secure name: none of them is a place to send a person. */
const OWN = new RegExp(`^https?://(${PRINTER.address.replace(/\./g, '\\.')}|muon-[a-z0-9-]+\\.local|[a-z2-7]{20}\\.muonlan\\.net)([:/]|$)`, 'i')

async function unreachable (page: Page) {
  const printer = await standInPrinter(page)
  printer.is = 'no name'
  await listed(page)
  await hostedControl(page)
}

async function noWayToItsOwnAddress (page: Page) {
  const links = await page.locator('a[href]').evaluateAll(all => all.map(a => (a as HTMLAnchorElement).href))
  expect(links.filter(href => OWN.test(href))).toEqual([])
  await expect(page.getByRole('button', { name: /own page|IP address|on this network$/i })).toHaveCount(0)
  await expect(page.getByRole('link', { name: /own page|IP address/i })).toHaveCount(0)
  expect(new URL(page.url()).origin).toBe(HOSTED)
  expect(page.context().pages()).toHaveLength(1)
}

test('KAN-14059: the printer’s page that could not open it leads to no address of the printer’s own', async ({ page, browserName }) => {
  await unreachable(page)
  await page.goto(`${HOSTED}/${PRINTER.slug}`)
  await ready(page)
  await expect(page.getByRole('button', { name: /Try again|Connect anyway/ }).first()).toBeVisible({ timeout: 40_000 })
  // Safari and Firefox have nothing left here: the question about muon3d.local, the page for every printer, comes last.
  await expect(page.getByTestId('muon-local-question')).toHaveCount(browserName === 'chromium' ? 0 : 1)
  await noWayToItsOwnAddress(page)
  if (browserName === 'chromium') return
  // "Cancel" puts the question away for this failure only.
  await page.getByTestId('muon-local-cancel').click()
  await expect(page.getByTestId('muon-local-question')).toHaveCount(0)
  await page.getByTestId('printer-opening-retry').click()
  await expect(page.getByTestId('muon-local-question')).toBeVisible({ timeout: 40_000 })
})

test('KAN-14059: a press on its card that fails leads to no address of the printer’s own', async ({ page }) => {
  await unreachable(page)
  await page.goto(`${HOSTED}/`)
  await ready(page)
  await page.getByRole('link', { name: `Open ${PRINTER.name}`, exact: true }).click()
  await expect(page.getByRole('button', { name: /Try again|Connect anyway/ }).first()).toBeVisible({ timeout: 40_000 })
  await noWayToItsOwnAddress(page)
})

test('KAN-14059: the signed-out page that could not open it leads to no address of the printer’s own', async ({ page }) => {
  await unreachable(page)
  await page.goto(`${HOSTED}/signed-out`)
  await ready(page)
  await page.getByTestId('nearby-open').click()
  await expect(page.getByTestId('route-choice-retry')).toBeVisible({ timeout: 40_000 })
  await noWayToItsOwnAddress(page)
})

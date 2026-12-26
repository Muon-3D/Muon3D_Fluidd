/**
 * KAN-13772: what a person sees in Safari and Firefox, which cannot ask a printer at its plain address from the hosted
 * page: no "Connect anyway", and no browser question about devices on the network. Every iPhone and iPad browser is
 * Safari's engine. The browser is left as it is here: nothing pretends to be another one, as the stand-ins for Chrome's
 * local network access do (e2e/fakes/lna.ts).
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { HOSTED, PRINTER, hostedControl, listed, standInPrinter } from './printer'

test.use({ serviceWorkers: 'block', signedIn: false })

/** Every plain request the page made to a printer. */
function plainRequests (page: Page) {
  const asked: string[] = []
  const to = new RegExp(`^(http|ws)://(${PRINTER.address.replace(/\./g, '\\.')}|[a-z0-9-]+\\.local)[:/]`)
  page.on('request', request => { if (to.test(request.url())) asked.push(request.url()) })
  page.on('websocket', socket => { if (to.test(socket.url())) asked.push(socket.url()) })
  return asked
}

async function hidden (page: Page) {
  const asked = plainRequests(page)
  const printer = await standInPrinter(page)
  printer.is = 'no name'
  await listed(page)
  await hostedControl(page)
  return asked
}

async function nothingChromeOnly (page: Page) {
  await expect(page.getByRole('button', { name: /Connect anyway|Connect without encryption/ })).toHaveCount(0)
  await expect(page.getByText('Chrome will ask to allow access')).toHaveCount(0)
}

test('KAN-13772: the printer’s page says the secure address is not answering in this browser, and offers no way without encryption', async ({ page }) => {
  const asked = await hidden(page)
  await page.goto(`${HOSTED}/${PRINTER.slug}`)
  await ready(page)
  await expect(page.getByText('secure address isn\'t answering in this browser')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText('open this page in Chrome on a computer')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible()
  await nothingChromeOnly(page)
  expect(asked).toEqual([])
})

test('KAN-13772: a press on its card stays on the list, says why, and asks nothing without encryption', async ({ page }) => {
  const asked = await hidden(page)
  await page.goto(`${HOSTED}/`)
  await ready(page)
  await page.getByRole('link', { name: `Open ${PRINTER.name}`, exact: true }).click()
  await expect(page.getByText('may be blocking the printer\'s secure address')).toBeVisible({ timeout: 30_000 })
  await expect(page).toHaveURL(`${HOSTED}/`)
  await nothingChromeOnly(page)
  expect(asked).toEqual([])
})

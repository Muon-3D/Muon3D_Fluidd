/**
 * The door behind the printer's QR code (KAN-13103; frames of KAN-9303 before it): /setup, /new and
 * /printers/new/{id} are one page; "Set up here" goes to /setup/find. The printer's muon_setup is faked (./setup-printer.ts); no printer is touched.
 */
import type { Page } from '@playwright/test'
import { expect, ready, test } from '../fixtures'
import { setupPrinter } from './setup-printer'

const EID = '3fa9c0de12ab34cd'
const identity = (page: Page, suffix: string) =>
  page.route('**/server/muon/identity', route => route.fulfill({ json: { result: { suffix, endpoint_id: EID + '0'.repeat(48) } } }))

const card = (page: Page) => page.locator('.setup-step h1')

for (const address of ['/setup', '/new', `/new?p=${EID}`, '/printers/new/8987', '/printers/new/8987?from=hotspot']) {
  test(`${address}: one main button, the app is coming, and nothing that leads nowhere`, async ({ page }) => {
    await setupPrinter(page)
    await identity(page, '8987')
    await page.goto(address)
    await ready(page)
    await expect(page.getByRole('heading', { name: 'Set up your printer' })).toBeVisible()
    await expect(page.getByTestId('new-printer-start')).toHaveText('Set up here')
    await expect(page.getByTestId('new-printer-app')).toHaveText('The app for iPhone and Android is coming.')
    await expect(page.getByTestId('new-printer-get-app')).toHaveCount(0)
    await expect(page.getByTestId('new-printer').locator('a[href*="muon3d.com"]')).toHaveCount(0)
  })
}

// The printer's own Wi-Fi has no internet: every request that leaves this origin is cut, and none may be needed.
test('with no internet at all the page and the steps still work, and ask for nothing from outside', async ({ page, baseURL }) => {
  const printer = await setupPrinter(page)
  await identity(page, '8987')
  const own = new URL(baseURL!).hostname
  const outside: string[] = []
  await page.context().route(url => url.hostname !== own && url.protocol.startsWith('http'), route => {
    outside.push(route.request().url())
    return route.abort('internetdisconnected')
  })
  await page.goto('/new?from=hotspot')
  await ready(page)
  await page.getByTestId('new-printer-start').click()
  await expect(card(page)).toHaveText('Choose Wi-Fi')
  expect(printer.posts.map(p => p.path)).toEqual(['clock', 'language', 'driver'])
  expect(outside).toEqual([])
})

test('Set up here goes straight into the steps, and on to Open', async ({ page }) => {
  const printer = await setupPrinter(page)
  await identity(page, '8987')
  await page.goto(`/new?p=${EID}`)
  await ready(page)
  await page.getByTestId('new-printer-start').click()
  // One press (KAN-9496): no second "Set up <name>" card.
  await expect(card(page)).toHaveText('Choose Wi-Fi')
  await page.getByTestId('wifi-HomeWiFi').click()
  await page.getByTestId('wifi-password').fill('correct horse battery staple')
  await page.getByTestId('wifi-connect').click()
  await page.getByTestId('join-continue').click()
  await page.getByTestId('name-field').fill('Workshop')
  await page.getByTestId('name-save').click()
  await page.getByTestId('update-later').click()
  await page.getByTestId('remote-skip').click()
  printer.finishAtPanel()
  await expect(page.getByTestId('new-printer-open')).toHaveText('Open Workshop')
})

test('a printer that knows who sets it up gets the token on every write', async ({ page }) => {
  const printer = await setupPrinter(page, { appSetup: true })
  await identity(page, '8987')
  await page.goto('/new')
  await ready(page)
  await page.getByTestId('new-printer-start').click()
  await expect(card(page)).toHaveText('Choose Wi-Fi')
  expect(printer.posts.map(p => p.path)).toEqual(['driver', 'clock', 'language'])
  expect(printer.posts[0].body).toMatchObject({ app_setup: 1 })
  expect(printer.posts.slice(1).map(p => p.body.driver_token)).toEqual(['tok-e2e', 'tok-e2e'])
})

test("the printer's screen follows the typing, and never gets the password", async ({ page }) => {
  const printer = await setupPrinter(page, { appSetup: true })
  await identity(page, '8987')
  await page.goto('/setup/find')
  await ready(page)
  await page.getByTestId('wifi-HomeWiFi').click()
  await page.getByTestId('wifi-password').fill('correct horse battery staple')
  await expect.poll(() => (printer.live.at(-1)?.live as { length?: number } | undefined)?.length).toBe(28)
  expect(JSON.stringify(printer.live)).not.toContain('correct horse')
})

test('a second device sees who is setting it up, and takes over only when it says so', async ({ page }) => {
  const printer = await setupPrinter(page, { appSetup: true })
  printer.holdFromPhone()
  await identity(page, '8987')
  await page.goto('/new')
  await ready(page)
  await expect(page.getByTestId('new-printer-held')).toHaveText('An iPhone is setting this printer up.')
  await page.getByTestId('new-printer-start').click()
  await expect(card(page)).toHaveText('An iPhone is setting Walnut up')
  printer.goQuiet()
  await expect(page.getByTestId('setup-start')).toHaveText('Take over')
  expect(printer.posts).toEqual([])
})

test('a link for another printer says so and offers no set-up; a bad id is not-found', async ({ page }) => {
  const printer = await setupPrinter(page)
  await identity(page, '8987')
  await page.goto('/printers/new/367a')
  await ready(page)
  await expect(page.getByTestId('new-printer-mismatch')).toContainText('367A')
  await expect(page.getByTestId('new-printer-start')).toHaveCount(0)
  expect(printer.posts).toEqual([])
  await page.goto('/printers/new/hello-world')
  await ready(page)
  await expect(page.getByTestId('new-printer')).toHaveCount(0)
  await expect(page.getByText('404 Not Found')).toBeVisible()
})

test('before the printer answers the walk says it is connecting, not that someone is setting it up', async ({ page }) => {
  await setupPrinter(page)
  await page.route('**/server/muon/setup', route => route.request().method() === 'GET' ? route.abort('connectionrefused') : route.fallback())
  await page.goto('/new')
  await ready(page)
  await page.getByTestId('new-printer-start').click()
  await expect(page.getByTestId('setup-connecting')).toContainText('Connecting to your printer')
  await expect(page.getByTestId('new-printer-walk')).not.toContainText('Someone is setting')
})

test('a printer that is already set up shows set-up done and Open, with no Set up here', async ({ page }) => {
  const printer = await setupPrinter(page)
  await identity(page, '8987')
  printer.finishAtPanel()
  await page.goto('/printers/new/8987')
  await ready(page)
  await expect(page.getByTestId('new-printer-start')).toHaveCount(0)
  await expect(page.getByTestId('new-printer-walk')).toContainText('is set up')
  await expect(page.getByTestId('new-printer-open')).toHaveText(/^Open /)
})

test('a printer with no set-up (old software) says so instead of connecting forever', async ({ page }) => {
  await setupPrinter(page)
  await page.route('**/server/muon/setup', route => route.fulfill({ status: 404, json: { error: { message: 'Not found' } } }))
  await page.goto('/new')
  await ready(page)
  await page.getByTestId('new-printer-start').click()
  await expect(page.getByTestId('setup-unavailable')).toContainText("can't be set up from a phone yet")
})

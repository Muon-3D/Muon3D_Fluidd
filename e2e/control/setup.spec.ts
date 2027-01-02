import type { Page } from '@playwright/test'
import { capture, clickStep, expect, ready, test } from '../setup/screens'
import { checkPhoneField } from './wifi-field'
import { setupPrinter, WRONG_PASSWORD } from './setup-printer'

const card = (page: Page) => page.locator('.setup-frame')
const title = (page: Page) => card(page).locator('h1')

async function startSetup (page: Page) {
  const printer = await setupPrinter(page)
  await page.goto('/setup')
  await ready(page)
  await expect(title(page)).toHaveText('Find your M1')
  await expect(card(page).locator('.sub')).toHaveText('Walnut · 8987')
  await clickStep(page, 'setup-start')
  await expect(title(page)).toHaveText('Choose your Wi-Fi')
  return printer
}

async function joinHome (page: Page, password: string) {
  await clickStep(page, 'wifi-HomeWiFi')
  await page.getByTestId('wifi-key').fill(password)
  // One Connect, under the password field: no second one in the footer.
  await expect(page.getByTestId('wifi-connect')).toHaveCount(1)
  await expect(page.locator('.muon-setup-steps__join').getByTestId('wifi-connect')).toBeVisible()
  await clickStep(page, 'wifi-connect')
}

test('the Wi-Fi key and Connect each have a row on phones', async ({ page }) => {
  await startSetup(page)
  await clickStep(page, 'wifi-HomeWiFi')
  const key = page.getByTestId('wifi-key')
  await capture(page)
  const original = page.viewportSize()!
  await page.setViewportSize({ width: 360, height: 640 })
  await expect(page.getByText('The password of your Wi-Fi.', { exact: true })).toBeVisible()
  await expect(page.getByTestId('wifi-connect')).toBeInViewport({ ratio: 1 })
  await checkPhoneField(page, key, page.getByTestId('wifi-connect'))
  await page.setViewportSize({ width: 360, height: 640 })
  await key.focus()
  await page.setViewportSize({ width: 360, height: 350 })
  await expect(key).toBeInViewport({ ratio: 1 })
  await expect(page.getByTestId('wifi-connect')).toBeInViewport({ ratio: 1 })
  await page.setViewportSize(original)
  const secret = 'example-join-key'
  const messages: string[] = []
  page.on('console', message => messages.push(message.text()))
  page.on('pageerror', error => messages.push(error.message))
  await key.fill(secret)
  await key.press('Enter')
  await expect(page.getByTestId('join-done')).toBeVisible()
  expect(page.url()).not.toContain(secret)
  expect(messages.join(' ')).not.toContain(secret)
  const stored = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))
  expect(stored).not.toContain(secret)
})

test('a new printer goes from Welcome to Finish, one step card at a time', async ({ page }, info) => {
  const printer = await startSetup(page)
  const progress = page.getByRole('progressbar', { name: 'Wi-Fi' })
  await expect(progress).toBeVisible()
  await expect(progress.locator('.current')).toHaveText('Wi-Fi')
  await expect(progress).toHaveAttribute('aria-valuetext', 'Step 2')
  expect(await progress.locator('.current').evaluate(el => parseFloat(getComputedStyle(el).fontSize) === 0)).toBe(info.project.name === 'phone')
  // The printer first hears who is there. The language goes with the network, the first thing the person sets.
  expect(printer.posts.map(p => p.path)).toEqual(['driver', 'clock'])

  await joinHome(page, 'correct horse battery staple')
  await expect(title(page)).toHaveText('Walnut is online')
  await expect(page.getByTestId('join-done')).toHaveText('It is on HomeWiFi now.')
  await clickStep(page, 'join-continue')

  await expect(title(page)).toHaveText('Name your printer')
  await page.getByTestId('name-field').fill('Workshop')
  await clickStep(page, 'name-save')

  await expect(title(page)).toHaveText('Update available')
  await clickStep(page, 'update-later')

  await expect(title(page)).toHaveText('Add Workshop to your account')
  await clickStep(page, 'remote-skip')

  await expect(title(page)).toHaveText('First calibration')
  // Required items happen at the printer; only the optional one can be skipped here.
  await expect(page.getByTestId('ready-skip-self_test')).toHaveCount(0)
  await clickStep(page, 'ready-skip-load_filament')

  printer.finishAtPanel()
  await expect(title(page)).toHaveText('Workshop', { timeout: 10_000 })
  await expect(card(page).locator('.sub')).toHaveText('is ready for its first print.')
  await expect(page.getByRole('link', { name: /Open/ })).toBeVisible()

  expect(printer.posts.map(p => [p.path, p.body])).toEqual(expect.arrayContaining([
    ['network', expect.objectContaining({ kind: 'wifi', ssid: 'HomeWiFi', psk: 'correct horse battery staple' })],
    ['name', expect.objectContaining({ name: 'Workshop' })],
    ['update', expect.objectContaining({ action: 'later' })],
    ['remote', expect.objectContaining({ mode: 'later' })],
    ['ready', expect.objectContaining({ action: 'skip', item: 'load_filament' })]
  ]))
  // Never the hotspot teardown: Wi-Fi goes through muon_setup's /network only.
  expect(printer.posts.some(p => p.path.includes('wifi'))).toBe(false)
})

test('a wrong password says so, and Try again reopens the same network', async ({ page }) => {
  await startSetup(page)
  await joinHome(page, WRONG_PASSWORD)
  await expect(title(page)).toHaveText('Wi-Fi didn’t connect')
  await expect(page.getByTestId('join-error')).toHaveText('That password didn’t work. Check it and try again.')
  await expect(card(page).locator('.sub')).toHaveText('HomeWiFi')
  await clickStep(page, 'join-retry')
  await expect(title(page)).toHaveText('HomeWiFi')
  await expect(page.getByTestId('wifi-HomeWiFi')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('wifi-key')).toHaveValue('')
})

test('a short password is refused before anything is sent', async ({ page }) => {
  const printer = await startSetup(page)
  await joinHome(page, 'short')
  await expect(card(page)).toContainText('8 to 63 characters')
  expect(printer.posts.filter(p => p.path === 'network')).toEqual([])
})

test('no Wi-Fi in range says so, and Skip asks first', async ({ page }) => {
  const printer = await setupPrinter(page, { networks: { ok: true, scanned_at: 1, ethernet: { present: true, carrier: false, address: null }, networks: [] } })
  await page.goto('/setup')
  await ready(page)
  await clickStep(page, 'setup-start')
  await expect(page.getByTestId('wifi-none')).toContainText('can’t see any Wi-Fi networks')
  await expect(page.getByTestId('wifi-connect')).toBeDisabled()
  await clickStep(page, 'wifi-skip')
  await expect(page.getByTestId('wifi-skip-confirm')).toContainText('will stay offline')
  await clickStep(page, 'wifi-skip-yes')
  await expect(title(page)).toHaveText('Name your printer')
  expect(printer.posts.find(p => p.path === 'skip')?.body).toMatchObject({ step: 'network' })
  // Back from Name goes to the skipped Wi-Fi step, through the printer's goto.
  await clickStep(page, 'setup-back')
  await expect(title(page)).toHaveText('Choose your Wi-Fi')
  expect(printer.posts.at(-1)).toMatchObject({ path: 'goto', body: { step: 'network' } })
})

test('the account step shows the link code, and Back cancels it', async ({ page }) => {
  const printer = await startSetup(page)
  await joinHome(page, 'correct horse battery staple')
  await clickStep(page, 'join-continue')
  await clickStep(page, 'name-save')
  await clickStep(page, 'update-later')
  await clickStep(page, 'remote-continue')
  await expect(page.getByTestId('link-code')).toHaveText('482913')
  await clickStep(page, 'link-cancel')
  await expect(title(page)).toHaveText('Add Walnut to your account')
  expect(printer.posts.map(p => p.path).slice(-2)).toEqual(['remote', 'remote/cancel'])
})

test("while the printer's screen is in charge, the page follows it", async ({ page }) => {
  const printer = await setupPrinter(page)
  printer.state.driver = { kind: 'panel', client_id: 'panel', since: 1, renewed: 1, lapsed: false }
  await page.goto('/setup')
  await ready(page)
  await expect(title(page)).toHaveText('Carry on at Walnut’s screen')
  expect(printer.posts).toEqual([])
})

test('a printer that is away shows the connecting card, with no footer', async ({ page }) => {
  await page.route('**/websocket*', route => route.abort())
  await page.route('**/server/muon/setup**', route => route.abort())
  await page.goto('/setup')
  await ready(page)
  await expect(page.getByTestId('setup-connecting')).toBeVisible()
  await expect(card(page).locator('footer')).toHaveCount(0)
})

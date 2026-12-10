import type { Page } from '@playwright/test'
import { test, expect, ready, PRINTER } from '../fixtures'
import { CONSOLE } from '../fakes/console'
import { useAppearance, type Theme } from '../theme'
import { expectNoA11yViolations } from '../a11y'
import { MOCK_PORT } from '../ports'

const titles = [
  'Is it on, at its home screen?',
  'Bluetooth on, in a browser that can use it',
  'Within about 10 m',
  'On Wi-Fi? The same network as this device',
  'Try its address',
  'Locked, or on someone else’s account?',
  'New or reset? Set it up'
]
const link = (page: Page) => page.getByTestId('dont-see-printer')
const dialog = (page: Page) => page.getByTestId('find-printer-dialog')
const status = (page: Page) => page.getByTestId('find-status')

test.use({ serviceWorkers: 'block' })
test.beforeEach(async ({ page }) => {
  await page.route(/^http:\/\/(?:192\.168\.|10\.|172\.20\.)/, route => route.abort())
})

async function home (page: Page, path = '/') {
  await page.goto(path)
  await ready(page)
  if (path === '/' || path.startsWith('/?')) {
    await expect(page.getByTestId('page-title')).toBeVisible({ timeout: 30_000 })
  }
}

async function openFind (page: Page) {
  await home(page)
  await link(page).click({ timeout: 8000 })
  await expect(dialog(page)).toBeVisible()
}

async function withoutBluetooth (page: Page) {
  await page.addInitScript(() => {
    delete (Navigator.prototype as Navigator & { bluetooth?: unknown }).bluetooth
  })
}

async function withBluetooth (page: Page) {
  await page.addInitScript(() => {
    const bytes = new Uint8Array(38)
    bytes[0] = 1
    bytes[4] = 182
    bytes.fill(9, 6)
    const gatt = {
      connected: true,
      connect: async () => gatt,
      disconnect: () => {},
      getPrimaryService: async () => ({
        getCharacteristic: async () => ({ readValue: async () => new DataView(bytes.buffer) })
      })
    }
    const device = Object.assign(new EventTarget(), { id: 'quill', name: 'muon-m1-b1-quill', gatt })
    const requests: unknown[] = []
    Object.defineProperty(window, 'findBluetoothRequests', { value: requests })
    Object.defineProperty(navigator, 'bluetooth', {
      value: Object.assign(new EventTarget(), {
        getAvailability: async () => true,
        requestDevice: async (options: unknown) => {
          requests.push(options)
          return device
        }
      })
    })
  })
}

test('2.1c the link opens a popup that searches at once', async ({ page }) => {
  await home(page)
  const before = page.url()
  await link(page).click({ timeout: 8000 })
  await expect(dialog(page)).toHaveRole('dialog')
  await expect(page).toHaveURL(before)
  await expect(status(page)).toContainText('Searching nearby and on this network…')
  await expect(status(page)).toHaveCSS('border-radius', '18px')
  const headings = page.getByTestId('find-checks').getByRole('heading')
  await expect(headings).toHaveCount(titles.length)
  for (const [index, title] of titles.entries()) {
    await expect(headings.nth(index)).toHaveAccessibleName(title)
  }
})

test('2.1c Try its address says to type the IP address, never muon.local, and there is Contact support', async ({ page }) => {
  await openFind(page)
  const checks = page.getByTestId('find-checks')
  await expect(checks).toContainText('Type the IP address shown on the printer’s screen, under Settings › Network.')
  await expect(checks).not.toContainText('muon.local')
  await expect(page.getByTestId('find-address')).toHaveAttribute('placeholder', '192.168.1.42')
  const support = page.getByTestId('find-contact-support')
  await expect(support).toHaveText('Contact support')
  await expect(support).toBeVisible()
})

test('2.1d nothing found after 12 s', async ({ page }) => {
  await withBluetooth(page)
  await page.clock.install()
  await openFind(page)
  await page.clock.runFor(12000)
  await expect(status(page)).toContainText('Nothing found yet')
  await expect(status(page)).toContainText('Searched Bluetooth and this network 12 s ago')
  await expect(page.getByTestId('find-search-bt')).toHaveText('Search over Bluetooth')
  await page.getByTestId('find-search-again').click()
  await expect(status(page)).toContainText('Searching nearby and on this network…')
})

test('2.1e a printer answers', async ({ page }) => {
  let answer = false
  const addr = `127.0.0.1:${MOCK_PORT}`
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
  await page.route(`${CONSOLE}/v1/links/nearby`, route => route.fulfill({
    headers,
    json: { printers: answer ? [{ printer_id: 'workshop-m1', name: 'Workshop M1', model: 'M1', linked: false, local_addrs: [addr] }] : [] }
  }))
  await page.route(`http://${addr}/server/muon/identity`, route => answer
    ? route.fulfill({ headers, json: { name: 'Workshop M1', display: 'Workshop M1', endpoint_id: 'workshop-m1', entry: 'open' } })
    : route.abort())
  await home(page)
  answer = true
  await link(page).click({ timeout: 8000 })
  await expect(status(page)).toContainText('Found Workshop M1')
  await expect(page.getByTestId('find-checks')).toHaveCSS('opacity', '0.55')
  // The found printer is outlined in the accent, with its picture.
  await expect(status(page)).toHaveCSS('box-shadow', /inset/)
  await expect(status(page).locator('img, svg, canvas').first()).toBeVisible()
  await status(page).getByRole('button', { name: 'Connect' }).click()
  await expect(dialog(page)).toHaveCount(0)
  await expect(page).toHaveURL(/\/workshop-m1(?:-[a-z0-9]+)?\/?$/)
})

test('2.1g Search over Bluetooth opens the browser chooser', async ({ page }) => {
  await withBluetooth(page)
  await page.clock.install()
  await openFind(page)
  await page.clock.runFor(12000)
  await page.getByTestId('find-search-bt').click()
  await expect(status(page)).toContainText('Found muon-m1-b1-quill')
  const requests = await page.evaluate(() => Reflect.get(window, 'findBluetoothRequests'))
  expect(requests).toEqual([expect.objectContaining({
    filters: [{ services: ['843ce1e6-c64c-4ac1-b06b-5afd8329b7f9'] }]
  })])
})

test('2.1g no Web Bluetooth shows Get the Muon3D app', async ({ page, context }) => {
  await withoutBluetooth(page)
  await context.route(/^https:\/\/(muon3d\.com|play\.google\.com)\//, route => route.fulfill({ body: 'App link' }))
  await page.clock.install()
  await openFind(page)
  await page.clock.runFor(12000)
  const app = page.getByTestId('find-get-app')
  await expect(app).toHaveText('Get the Muon3D app')
  const expected = await app.getAttribute('href')
  expect(expected).toMatch(/^https:\/\/(muon3d\.com\/app|play\.google\.com\/store\/apps\/details\?id=com\.muon3d\.app)$/)
  const [popup] = await Promise.all([page.waitForEvent('popup'), app.click()])
  await expect(popup).toHaveURL(expected!)
  await popup.close()
})

test('2.1f phone: a full page under the top bar, with checks as cards and a teal Back', async ({ page }, { project }) => {
  test.skip(project.name !== 'phone', 'Phone frame')
  await openFind(page)
  const viewport = page.viewportSize()!
  const bar = (await page.locator('.app-header').boundingBox())!
  await expect(page.locator('.app-header')).toBeVisible()
  await expect.poll(async () => {
    const box = await dialog(page).boundingBox()
    return box && [Math.round(box.x), Math.round(box.width), Math.round(box.y + box.height), Math.abs(Math.round(box.y - (bar.y + bar.height))) <= 1]
  }).toEqual([0, viewport.width, viewport.height, true])
  expect(await dialog(page).evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await expect(page.getByTestId('find-back')).toHaveText(/Printers/)
  await expect(page.getByTestId('find-back')).not.toHaveCSS('color', 'rgba(0, 0, 0, 0)')
  const check = page.getByTestId('find-checks').getByRole('listitem').first()
  await expect(check).toHaveCSS('border-radius', /^(1[0-9]|[2-9][0-9])px/)
  await expect(check).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(dialog(page).getByRole('button', { name: 'Close' })).toBeHidden()
  await page.getByTestId('find-back').click()
  await expect(dialog(page)).toHaveCount(0)
  await expect(link(page)).toBeFocused()
})

test('2.1f phone: Back closes the page and the UI close pops its own history entry', async ({ page }, { project }) => {
  test.skip(project.name !== 'phone', 'Phone frame')
  await home(page)
  const before = await page.evaluate(() => history.length)
  await link(page).click({ timeout: 8000 })
  await expect(dialog(page)).toBeVisible()
  expect(await page.evaluate(() => history.length)).toBe(before + 1)
  await page.goBack()
  await expect(dialog(page)).toHaveCount(0)
  await expect(page.getByTestId('page-title')).toBeVisible()
  await link(page).click()
  await expect(dialog(page)).toBeVisible()
  await page.getByTestId('find-back').click()
  await expect(dialog(page)).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => history.state?.findPrinter ?? null)).toBeNull()
  await link(page).click()
  await expect(dialog(page)).toBeVisible()
  await page.getByTestId('find-back').click()
  await expect(dialog(page)).toHaveCount(0)
  // Opened and closed twice: still one entry, not one per opening.
  expect(await page.evaluate(() => history.length)).toBeLessThanOrEqual(before + 1)
})

test('2.1c desktop: a popup over the printers page, not a full page', async ({ page }, { project }) => {
  test.skip(project.name === 'phone', 'Desktop frame')
  await openFind(page)
  const box = (await dialog(page).boundingBox())!
  expect(box.width).toBeLessThanOrEqual(640)
  expect(box.x).toBeGreaterThan(0)
  await expect(page.getByTestId('find-back')).toBeHidden()
})

test('R-134 no Add a printer on the home', async ({ page }) => {
  for (const path of ['/', '/?view=list']) {
    await home(page, path)
    await expect(page.getByTestId('add-printer')).toHaveCount(0)
    await expect(page.getByText('Add a printer', { exact: false })).toHaveCount(0)
  }
  await page.keyboard.press('Control+k')
  const palette = page.getByTestId('command-bar')
  await palette.getByRole('textbox').fill('add')
  await expect(palette.getByText('Don’t see your printer?')).toBeVisible()
  await expect(palette.getByText('Add a printer')).toHaveCount(0)
  const before = page.url()
  await palette.getByText('Don’t see your printer?').click()
  await expect(dialog(page)).toBeVisible()
  await expect(page).toHaveURL(before)
})

test('Try its address uses the existing address validation', async ({ page }) => {
  await openFind(page)
  await page.getByTestId('find-address').fill('http://[')
  await page.getByTestId('find-address-connect').click()
  await expect(dialog(page).getByRole('alert')).toContainText("That isn't an address")
  await expect(dialog(page)).toBeVisible()
})

test('R-146 Esc closes and focus returns to the link', async ({ page }, { project }) => {
  await openFind(page)
  const before = page.url()
  // On a phone the page's Back button takes the place of the close button.
  await expect(project.name === 'phone' ? page.getByTestId('find-back') : dialog(page).getByRole('button', { name: 'Close' })).toBeFocused()
  await page.keyboard.press('1')
  await page.keyboard.press('Shift+Tab')
  // Shift+Tab from Close wraps to the footer's last link: Contact support (frame 2.1c footer order).
  await expect(dialog(page).getByRole('link', { name: /Contact support/ })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog(page)).toHaveCount(0)
  await expect(link(page)).toBeFocused()
  await link(page).click()
  await expect(dialog(page)).toBeVisible()
  await page.mouse.click(2, 2)
  await expect(dialog(page)).toHaveCount(0)
  await expect(link(page)).toBeFocused()
  await expect(page).toHaveURL(before)
})

test.describe('printer served', () => {
  test.use({ printerHosted: true })

  test('is the old Control: Add printer stays the way in, with no Don’t see your printer? and no palette command', async ({ page }) => {
    await home(page, PRINTER)
    await home(page)
    await expect(link(page)).toHaveCount(0)
    await expect(page.getByTestId('add-printer')).toHaveText('Add printer')
    await page.keyboard.press('Control+k')
    const palette = page.getByTestId('command-bar')
    await palette.getByRole('textbox').fill('add')
    await expect(palette.getByText('Don’t see your printer?')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await page.getByTestId('add-printer').click()
    await expect(page.getByTestId('add-printer-sheet')).toBeVisible()
  })
})

test.describe('themes', () => {
  test('light and dark', async ({ page }) => {
    const background: Partial<Record<Theme, string>> = {}
    for (const theme of ['light', 'dark'] as const) {
      await useAppearance(page, theme)
      await openFind(page)
      const application = page.locator('.v-application').first()
      await expect(application).toHaveClass(new RegExp(`theme--${theme}`))
      await expect(application).not.toHaveClass(new RegExp(`theme--${theme === 'dark' ? 'light' : 'dark'}`))
      background[theme] = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--m3d-bg').trim())
      expect(background[theme]).not.toBe('')
      await expectNoA11yViolations(page, { include: '[data-tid="find-printer-dialog"]' })
    }
    expect(background.light).not.toBe(background.dark)
  })
})

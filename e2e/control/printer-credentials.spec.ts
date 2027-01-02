import { type Page } from '@playwright/test'
import { expect, ready, test } from '../fixtures'
import { MOCK_PORT } from '../ports'

test.use({ serviceWorkers: 'block' })

// Serve the same Vite app at a non-loopback HTTP origin. Leave the browser's
// secure-context decision and the app's credential policy untouched.
async function printerOrigin (page: Page, baseURL: string, secure: boolean) {
  if (secure) return baseURL
  const origin = 'http://printer.test'
  await page.route(origin + '/**', async route => {
    const url = new URL(route.request().url())
    if (url.pathname === '/config.json') {
      return route.fulfill({ json: { blacklist: [url.hostname], endpoints: [`http://localhost:${MOCK_PORT}`], hosted: false } })
    }
    if (url.pathname === '/muon/lan-printers.json') return route.fulfill({ status: 404 })
    return route.continue({ url: baseURL + url.pathname + url.search })
  })
  return origin
}

for (const secure of [false, true]) {
  const label = secure ? 'secure loopback' : 'non-loopback HTTP'

  test(`${label} printer sign-in`, async ({ page, baseURL }) => {
    const origin = await printerOrigin(page, baseURL!, secure)
    await page.route('**/server/database/item**', route => route.fulfill({
      status: 401, headers: { 'access-control-allow-origin': '*' }, json: { error: { code: 401, message: 'Unauthorized' } }
    }))
    await page.goto(origin + '/login')
    await ready(page)
    expect(await page.evaluate(() => window.isSecureContext)).toBe(secure)
    const login = page.locator('.login-card')
    await expect(login).toBeVisible()
    await expect(login.locator('input[type=password]')).toHaveCount(secure ? 1 : 0)
    await expect(login.locator('input[autocomplete=username]')).toHaveCount(secure ? 1 : 0)
    await expect(login.locator('button[type=submit]')).toHaveCount(secure ? 1 : 0)
    if (!secure) await expect(login).toContainText('Open Muon3D Print over HTTPS to sign in to this printer.')
  })

  test(`${label} Add printer keeps open printers usable and gates keys`, async ({ page, baseURL }) => {
    const origin = await printerOrigin(page, baseURL!, secure)
    await page.goto(origin)
    await ready(page)
    expect(await page.evaluate(() => window.isSecureContext)).toBe(secure)
    await page.getByTestId('find-printer-link').click()
    await page.getByTestId('find-setup').click()
    await page.getByTestId('add-printer-sheet').getByTestId('enter-address').click()
    const dialog = page.getByTestId('add-printer-dialog')
    for (const brand of ['OctoPrint', 'Klipper (Moonraker)']) {
      await dialog.getByRole('button', { name: brand }).click()
      await expect(dialog.locator('input[type=password]')).toHaveCount(secure ? 1 : 0)
      await expect(dialog.getByRole('checkbox', { name: 'Remember on this device' })).toHaveCount(secure ? 1 : 0)
      await expect(dialog.getByText('Open Muon3D Print over HTTPS to use a printer key.')).toHaveCount(secure ? 0 : 1)
      await expect(dialog.getByRole('button', { name: 'Ask OctoPrint for a key' })).toHaveCount(secure && brand === 'OctoPrint' ? 1 : 0)
    }
    let identified = false
    await page.routeWebSocket('ws://192.168.88.9/websocket', socket => {
      socket.onMessage(data => {
        const message = JSON.parse(String(data))
        if (message.method === 'server.connection.identify') {
          expect(message.params).not.toHaveProperty('api_key')
          identified = true
        }
      })
    })
    await page.route('http://192.168.88.9/**', route => {
      expect(route.request().headers()['x-api-key']).toBeUndefined()
      return route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { result: {} } })
    })
    await dialog.getByLabel('Name', { exact: true }).fill('Open workshop printer')
    await dialog.getByPlaceholder('192.168.1.20').fill('192.168.88.9')
    await dialog.getByRole('button', { name: 'Check printer' }).click()
    await expect(dialog.getByTestId('add-printer-probe')).toHaveText('Printer found.')
    await dialog.getByRole('button', { name: 'Add printer', exact: true }).click()
    await expect(dialog).toBeHidden()
    await expect.poll(() => identified).toBe(true)
    await expect(page.getByText('Open workshop printer', { exact: true }).first()).toBeVisible()
  })
}

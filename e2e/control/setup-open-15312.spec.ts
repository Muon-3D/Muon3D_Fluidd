import { expect, ready, test } from '../fixtures'
import { setupPrinter } from './setup-printer'

test('KAN-15312: the same Wi-Fi password field stays open for 65 seconds', async ({ page }) => {
  test.setTimeout(120_000)
  await setupPrinter(page)
  // The page can read the printer, but the normal dashboard socket never opens.
  const endpointId = 'ab'.repeat(30) + '8987'
  await page.addInitScript(id => {
    const apiUrl = location.origin
    localStorage.setItem('appInstances', JSON.stringify([{
      name: 'Walnut', apiUrl, socketUrl: apiUrl.replace(/^http/, 'ws') + '/websocket', active: true, endpointId: id
    }]))
  }, endpointId)
  await page.routeWebSocket('**/websocket*', ws => ws.close())
  await page.route('**/server/muon/identity', route => route.fulfill({
    json: { result: { name: 'Walnut', suffix: '8987', endpoint_id: endpointId } }
  }))
  await page.goto('/printers/new/8987')
  await ready(page)
  await page.getByTestId('new-printer-start').click()
  await page.getByTestId('wifi-HomeWiFi').click()
  const password = page.getByTestId('wifi-password')
  await password.fill('half')
  const original = await password.elementHandle()
  await page.waitForTimeout(65_000)
  expect(await original.evaluate(input => input.isConnected)).toBe(true)
  await expect(password).toBeFocused()
  await expect(password).toHaveValue('half')
})

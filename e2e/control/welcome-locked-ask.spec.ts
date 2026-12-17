/**
 * Jack's 9 Dec rule: a printer locked by its owner is still listed and offers "Ask for permission",
 * including on first run with nothing saved (the welcome panel), where it must not be a bare row.
 */
import { test, expect, ready } from '../fixtures'
import { CONSOLE } from '../fakes/console'

test.use({ signedIn: true, serviceWorkers: 'block', configuredPrinter: false })

test('first run with a locked nearby printer lists it with Ask for permission', async ({ page }) => {
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key' }
  const id = 'd4'.repeat(32)
  await page.route(`${CONSOLE}/v1/printers`, route =>
    route.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify({ printers: [] }) }))
  await page.route(`${CONSOLE}/v1/links/nearby`, route => route.fulfill({
    headers,
    json: { printers: [{ printer_id: id, name: 'Locked Studio', model: 'M1', linked: true, access: 'locked', local_addrs: [] }] }
  }))
  let requests = 0
  await page.route(`**/v1/printers/${id}/access-requests`, route => {
    if (route.request().method() === 'POST') requests++
    return route.fulfill({ headers, json: { status: 'pending', id: 'request1' } })
  })
  await page.goto('/')
  await ready(page)
  const locked = page.getByTestId('welcome-locked')
  await expect(locked).toContainText('Locked Studio', { timeout: 30_000 })
  await expect(locked.getByRole('button')).toHaveCount(1)
  await locked.getByRole('button', { name: 'Ask for permission' }).click()
  await expect(locked.getByTestId('locked-ask')).toHaveText('Asked. Waiting for the owner')
  await expect(locked.getByTestId('locked-ask')).toBeDisabled()
  expect(requests).toBe(1)
})

import { expect, test } from '../fixtures'
import { CONSOLE } from '../fakes/console'
import { ROUTE_PRINTER, useAllRoutes } from '../fakes/routes'

test.use({ signedIn: true, serviceWorkers: 'block' })

test('a refused route offers one viewer request and leaves emergency stop usable', async ({ page, account, open }) => {
  await useAllRoutes(page, account, { lan: true })
  const printer = `${CONSOLE}/v1/printers/${ROUTE_PRINTER.id}`
  const headers = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'authorization, content-type, idempotency-key',
    'access-control-allow-methods': '*'
  }
  let requests = 0
  await page.route(`${printer}/access-requests`, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    expect(route.request().method()).toBe('POST')
    requests++
    return route.fulfill({ status: 202, headers, json: { status: 'pending', id: 'ask1', expires_at: Math.floor(Date.now() / 1000) + 86400 } })
  })
  await page.route(`${CONSOLE}/v1/approvals/ask1`, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    expect(route.request().method()).toBe('GET')
    return route.fulfill({ headers, json: { approval: { id: 'ask1', kind: 'access_request', state: 'allowed', printer_id: null, printer_name: null } } })
  })

  await open('/connection')
  const stop = page.getByTestId('estop').filter({ visible: true }).first()
  await expect(stop).toBeEnabled()
  await page.route(`${printer}/access`, route => route.request().method() === 'OPTIONS'
    ? route.fulfill({ status: 204, headers })
    : route.fulfill({ status: 403, headers, json: { error: 'owner_only' } }))
  await page.getByRole('button', { name: 'Connect Muon3D Cloud' }).click({ timeout: 15000 })
  const status = page.getByTestId('access-status')
  await expect(status).toHaveText("You don't have access to this printer")
  await expect(page.getByTestId('muon-local-question')).toHaveCount(0)
  await expect(stop).toBeVisible()
  await expect(stop).toBeEnabled()
  await stop.click({ trial: true })
  await page.getByRole('button', { name: 'Request access' }).click()
  await expect(status).toContainText("We've asked the owner")
  await expect(stop).toBeEnabled()
  await page.getByRole('button', { name: 'Check now' }).click()
  await expect(status).toContainText('viewer access')
  expect(requests).toBe(1)
})

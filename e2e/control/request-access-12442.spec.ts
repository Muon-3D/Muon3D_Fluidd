import { expect, test } from '../fixtures'
import { MOCK_PORT } from '../ports'
import { CONSOLE } from '../fakes/console'
import { ROUTE_PRINTER, useAllRoutes } from '../fakes/routes'

test.use({ signedIn: true, serviceWorkers: 'block' })

test('a refused route offers one viewer request and leaves emergency stop usable', async ({ page, account, open }) => {
  await useAllRoutes(page, account, { lan: true })
  // The saved local session can still stop this printer when a new remote grant is refused.
  account.printers[0].role = 'viewer'
  await page.addInitScript(({ port, id, name }) => {
    localStorage.setItem('appInstances', JSON.stringify([{
      active: true, name, endpointId: id, mdnsHost: 'muon-boxwood-367a.local',
      apiUrl: `http://localhost:${port}`, socketUrl: `ws://localhost:${port}/websocket`
    }]))
  }, { port: MOCK_PORT, ...ROUTE_PRINTER })
  const printer = `${CONSOLE}/v1/printers/${ROUTE_PRINTER.id}`
  const headers = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'authorization, content-type, idempotency-key',
    'access-control-allow-methods': '*'
  }
  let settingsReads = 0
  await page.route('**/muon-link/network/settings', route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    settingsReads++
    return route.fulfill({ headers, json: { current_path: 'local', viewer_estop_local: true } })
  })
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
  await expect.poll(() => settingsReads).toBeGreaterThan(0)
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

test('a link from a printer page waits for confirmation in Control', async ({ page }) => {
  const id = 'c3ab'.repeat(16)
  let sent = 0
  await page.route(`${CONSOLE}/v1/printers/${id}/access-requests`, route => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type' }
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    sent++
    return route.fulfill({ status: 202, headers, json: { status: 'pending', id: 'ask2', expires_at: Math.floor(Date.now() / 1000) + 86400 } })
  })
  await page.goto(`/#/?requestAccess=${id}`)
  const prompt = page.getByTestId('request-in-control')
  await expect(prompt).toContainText("You don't have access to this printer")
  expect(sent).toBe(0)
  await prompt.getByRole('button', { name: 'Request access' }).click()
  await expect(prompt).toContainText("We've asked the owner")
  expect(sent).toBe(1)
})

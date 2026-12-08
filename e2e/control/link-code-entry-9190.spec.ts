/**
 * I-882 / KAN-9190: the code entry takes the code as the printer's screen shows it, six digits in two groups of three
 * ("482 291"). With or without the space, with dashes or other marks, the claim is for the same six digits.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { CONSOLE } from '../fakes/console'
import { lna } from '../fakes/lna'
import { useAllRoutes } from '../fakes/routes'
import { MOCK_PORT, VITE_PORT } from '../ports'

test.use({ serviceWorkers: 'block', signedIn: true })

const HOSTED = 'https://control.e2e.test'
const SLOE = { id: '8f21abcd'.repeat(8), name: 'Sloe b26d' }
const item = (page: Page, name: string) => page.locator('.v-list-item').getByText(name, { exact: true })

async function hostedPage (page: Page) {
  await page.route(`${HOSTED}/**`, async route => {
    const url = new URL(route.request().url())
    const response = await route.fetch({ url: `http://localhost:${VITE_PORT}${url.pathname}${url.search}` })
    if (url.pathname !== '/config.json') return route.fulfill({ response })
    const config = await response.json()
    config.blacklist = [...(config.blacklist ?? []), 'localhost', '127.0.0.1']
    config.endpoints = [`http://localhost:${MOCK_PORT}`]
    return route.fulfill({ response, json: config })
  })
}

async function nearby (page: Page, addrs: string[]) {
  await page.route(`${CONSOLE}/v1/links/nearby`, route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key' },
    body: JSON.stringify({ printers: [{ printer_id: SLOE.id, name: SLOE.name, model: 'M1', linked: false, local_addrs: addrs }] })
  }))
}

async function start (page: Page, account: Parameters<typeof useAllRoutes>[1], addrs: string[]) {
  await lna(page, 'unsupported')
  await useAllRoutes(page, account)
  await page.addInitScript(([id, name]) => {
    localStorage.setItem('appInstances', JSON.stringify([{
      name, apiUrl: 'http://muon-sloe-b26d.local', socketUrl: 'ws://muon-sloe-b26d.local/websocket', active: false, endpointId: id, mdnsHost: 'muon-sloe-b26d.local'
    }]))
  }, [SLOE.id, SLOE.name])
  await nearby(page, addrs)
  await hostedPage(page)
  await page.goto(`${HOSTED}/`)
  await ready(page)
  await page.getByRole('button', { name: `Options for ${SLOE.name}`, exact: true }).first().click()
}

test.describe('Link code entry matches the panel', () => {
  test('a code typed as the screen shows it, or with dashes, claims the six digits', async ({ page, account }) => {
    const claimed: string[] = []
    await page.route(`${CONSOLE}/v1/links/claim`, route => {
      claimed.push(JSON.parse(route.request().postData() ?? '{}').code)
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key' },
        body: JSON.stringify({ printer_id: SLOE.id, name: SLOE.name, state: 'pending', expires_at: Math.floor(Date.now() / 1000) + 300 })
      })
    })
    await start(page, account, ['192.168.1.78'])
    await item(page, 'Link to my account').click()
    const input = page.getByTestId('link-code-input').locator('input')
    await input.fill('482-291')
    await expect(page.getByText('Confirm on the printer', { exact: true })).toBeVisible()
    expect(claimed).toEqual(['482291'])
  })

  test('the field shows the code grouped in threes, as the panel does', async ({ page, account }) => {
    await start(page, account, ['192.168.1.78'])
    await item(page, 'Link to my account').click()
    const input = page.getByTestId('link-code-input').locator('input')
    await input.pressSequentially('4822')
    await expect(input).toHaveValue('482 2')
  })
})

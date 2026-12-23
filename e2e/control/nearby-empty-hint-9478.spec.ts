/**
 * KAN-9478: on the hosted https page, a nearby list that comes back empty says so, and signed out offers a way
 * forward. Served at an https origin the way link-offer-9190.spec.ts does.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { CONSOLE, consoleState } from '../fakes/console'
import { lna } from '../fakes/lna'
import { useAllRoutes } from '../fakes/routes'
import { VITE_PORT } from '../ports'

test.use({ serviceWorkers: 'block', signedIn: false })

const HOSTED = 'https://control.e2e.test'

test('an empty nearby list shows one line and Sign in, signed out', async ({ page }: { page: Page }) => {
  await lna(page, 'unsupported')
  await useAllRoutes(page, consoleState())
  await page.route(`${CONSOLE}/v1/links/nearby`, route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key' },
    body: JSON.stringify({ printers: [] })
  }))
  await page.route(`${HOSTED}/**`, async route => {
    const url = new URL(route.request().url())
    const response = await route.fetch({ url: `http://localhost:${VITE_PORT}${url.pathname}${url.search}` })
    if (url.pathname !== '/config.json') return route.fulfill({ response })
    const config = await response.json()
    config.blacklist = [...(config.blacklist ?? []), 'localhost', '127.0.0.1']
    config.endpoints = []
    return route.fulfill({ response, json: config })
  })
  await page.goto(`${HOSTED}/`)
  await ready(page)
  const line = page.getByTestId('nearby-empty')
  await expect(line).toBeVisible()
  await expect(line).toContainText('No printers found on this network right now.')
  await expect(page.getByTestId('nearby-sign-in')).toBeVisible()
  await expect(page.getByTestId('nearby-add')).toHaveCount(0)
})

/**
 * KAN-7615 (Jack, 30 Nov): the Printers list on control.muon3d.com showed a printer named after the page itself,
 * "control.muon3d.com", stuck on Connecting. A saved entry whose address is the hosted page's own origin was restored
 * as the printer to open; the page is not a printer, so nothing may be offered or opened at its own address.
 *
 * The page is served at an https origin the way connect-local-status-6743.spec.ts does, with that host blacklisted
 * (as control.muon3d.com is in config.json). Desktop and phone run it.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { fetchHosted } from '../module-cache'
import { MOCK_PORT, VITE_PORT } from '../ports'
import { usePrinter, PRESETS } from './printer'

test.use({ serviceWorkers: 'block' })

const HOSTED_HOST = 'control.e2e.test'
const HOSTED = `https://${HOSTED_HOST}`
const MOCK = `http://localhost:${MOCK_PORT}`

async function hostedPage (page: Page) {
  await page.route(`${HOSTED}/**`, async route => {
    const url = new URL(route.request().url())
    const response = await fetchHosted(route, `http://localhost:${VITE_PORT}${url.pathname}${url.search}`)
    if (url.pathname !== '/config.json') return route.fulfill({ response })
    const config = await response.json()
    config.blacklist = [...(config.blacklist ?? []), HOSTED_HOST, 'localhost', '127.0.0.1']
    config.endpoints = [MOCK]
    return route.fulfill({ response, json: config })
  })
}

test('a saved entry at the hosted page itself is never a printer row, and is forgotten', async ({ page }) => {
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await page.addInitScript(({ host }) => {
    localStorage.setItem('appInstances', JSON.stringify([
      { name: host, apiUrl: `https://${host}`, socketUrl: `wss://${host}/websocket`, active: true },
      { name: 'Walnut', apiUrl: 'http://muon-walnut-aaaa.local', socketUrl: 'ws://muon-walnut-aaaa.local/websocket', active: false }
    ]))
  }, { host: HOSTED_HOST })
  await hostedPage(page)
  await page.goto(`${HOSTED}/`)
  await ready(page)
  await expect(page.getByText('Walnut', { exact: true }).first()).toBeVisible()
  await expect(page.getByText(HOSTED_HOST)).toHaveCount(0)
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('appInstances') ?? '[]').map((i: { name: string }) => i.name))
  expect(saved).toEqual(['Walnut'])
  await page.unrouteAll({ behavior: 'ignoreErrors' })
})

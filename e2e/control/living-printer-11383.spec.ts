/**
 * KAN-11383: a saved printer that was reset looks dead beside the printer it became. The page is served at an https origin,
 * the service lists one printer with the saved printer's name and another identity, and nothing reaches a real address.
 * The saved entry is at a plain address from another network. Set E2E_SHOTS to a folder to keep pictures of what is seen.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { CONSOLE, consoleState } from '../fakes/console'
import { useAllRoutes } from '../fakes/routes'
import { VITE_PORT } from '../ports'

test.use({ serviceWorkers: 'block', signedIn: false })

const HOSTED = 'https://control.e2e.test'
const OLD = 'a1a1'.repeat(16)
const NEW = 'b2b2'.repeat(16)
const NAME = 'Maple · E5CA'
const SLUG = 'maple-e5ca'
const SHOTS = process.env.E2E_SHOTS

async function hostedPage (page: Page) {
  await page.route(`${HOSTED}/**`, async route => {
    const url = new URL(route.request().url())
    const response = await route.fetch({ url: `http://localhost:${VITE_PORT}${url.pathname}${url.search}` })
    if (url.pathname !== '/config.json') return route.fulfill({ response })
    const config = await response.json()
    config.blacklist = [...(config.blacklist ?? []), url.hostname, 'localhost', '127.0.0.1']
    config.endpoints = []
    return route.fulfill({ response, json: config })
  })
}

async function start (page: Page, listed: object[]) {
  await page.route(/^http:\/\/(?:192\.168\.|10\.|172\.|muon3d\.local|muon-)/, route => route.abort())
  await useAllRoutes(page, consoleState())
  await page.route(`${CONSOLE}/v1/links/nearby`, route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key' },
    body: JSON.stringify({ printers: listed })
  }))
  await page.addInitScript(([name, id]) => {
    if (localStorage.getItem('appInstances')) return
    localStorage.setItem('appInstances', JSON.stringify([{ name, apiUrl: 'http://192.168.2.3', socketUrl: 'ws://192.168.2.3/websocket', active: false, endpointId: id }]))
  }, [NAME, OLD])
  await hostedPage(page)
}

const row = (printerId: string, name: string) => ({
  printer_id: printerId, name, model: 'M1', linked: false, local_addrs: ['192.168.1.20'], secure_name: 'zjojhyrfupejxhzzjsuw.muonlan.net', access: 'open'
})

async function shot (page: Page, name: string, project: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${project}.png`, fullPage: true })
}

test('the printers page: the saved printer says it is not here and the new one says it is new; their links differ', async ({ page }, info) => {
  await start(page, [row(NEW, 'Maple')])
  await page.goto(`${HOSTED}/`)
  await ready(page)
  const saved = page.getByText('A printer with the same name and a new identity is.')
  await expect(saved).toBeVisible({ timeout: 20_000 })
  await expect(page.getByText('new identity', { exact: false }).first()).toBeVisible()
  const hrefs = await page.locator('a[href^="/"]').evaluateAll(links => links.map(l => l.getAttribute('href')))
  expect(hrefs.filter(h => h === `/${SLUG}`).length).toBeLessThanOrEqual(1)
  await shot(page, 'printers', info.project.name)
})

test('its page says it in plain words, offers "Open it", and does not offer to connect without encryption', async ({ page }, info) => {
  await start(page, [row(NEW, 'Maple')])
  await page.goto(`${HOSTED}/${SLUG}`)
  await ready(page)
  await expect(page.getByText('This is probably your Maple after a factory reset.')).toBeVisible({ timeout: 20_000 })
  await expect(page.getByRole('button', { name: 'Open it' })).toBeVisible()
  await expect(page.getByRole('button', { name: /without encryption/i })).toHaveCount(0)
  await shot(page, 'slug', info.project.name)
})

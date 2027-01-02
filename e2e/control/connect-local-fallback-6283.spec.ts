/**
 * KAN-6283 (Jack, 24 Nov, BT Home Hub): the router's DNS rebinding protection returns nothing for
 * `<id>.muonlan.net`, so the in-place probe of the printer's secure name fails although the printer is right here.
 *
 * Control offers other routes on the hosted page. A printer on another network says so and never sends anyone to sign in.
 *
 * The page is served at an https origin the way connect-local-same-tab.spec.ts does; the printer's secure origin
 * is a stub that refuses the connection (what a name that does not resolve looks like to the page).
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { fetchHosted } from '../module-cache'
import { CONSOLE } from '../fakes/console'
import { allowDirectHttp, lna, type LnaMode } from '../fakes/lna'
import { addressRoutes, expectBoxwoodFallback, expectNoPlainChoice } from './address-fallback'
import { ROUTE_PRINTER, useAllRoutes } from '../fakes/routes'
import { MOCK_PORT, VITE_PORT } from '../ports'

test.use({ serviceWorkers: 'block', signedIn: true })

const HOSTED = 'https://control.e2e.test'
const SECURE = 'abcdefghijklmnopqrst.muonlan.net'
const IP = '192.168.1.20'
const item = (page: Page, name: string) => page.locator('.v-list-item').getByText(name, { exact: true })

async function hostedPage (page: Page) {
  await page.route(`${HOSTED}/**`, async route => {
    const url = new URL(route.request().url())
    const response = await fetchHosted(route, `http://localhost:${VITE_PORT}${url.pathname}${url.search}`)
    if (url.pathname !== '/config.json') return route.fulfill({ response })
    const config = await response.json()
    config.blacklist = [...(config.blacklist ?? []), url.hostname, 'localhost', '127.0.0.1']
    config.endpoints = [`http://localhost:${MOCK_PORT}`]
    return route.fulfill({ response, json: config })
  })
}

async function nearby (page: Page, printers: Array<{ id: string, name: string, addrs: string[], secure?: string }>) {
  await page.route(`${CONSOLE}/v1/links/nearby`, route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key' },
    body: JSON.stringify({
      printers: printers.map(p => ({
        printer_id: p.id, name: p.name, model: 'M1', linked: true, local_addrs: p.addrs, ...(p.secure ? { secure_name: p.secure } : {})
      }))
    })
  }))
}

/** The printer's secure origin never answers: the name does not resolve. */
async function unresolvedName (page: Page) {
  await page.route(/^https:\/\/[a-z2-7]{20}\.muonlan\.net\/.*/, route => route.abort('namenotresolved'))
}

/** A missing or refused permission in Chromium, and the native browser elsewhere. */
async function start (page: Page, account: Parameters<typeof useAllRoutes>[1], beside: boolean, mode: LnaMode = 'unsupported') {
  const access = await addressRoutes(page, account, mode)
  await lna(page, access, IP)
  ;(account.printers[0] as unknown as { secure_name: string }).secure_name = SECURE
  await nearby(page, beside ? [{ id: ROUTE_PRINTER.id, name: ROUTE_PRINTER.name, addrs: [IP], secure: SECURE }] : [])
  await hostedPage(page)
  await page.goto(`${HOSTED}/`)
  await ready(page)
  if (access !== 'native') await allowDirectHttp(page)
  return access
}

async function connectLocally (page: Page) {
  await page.getByTestId('view-list').click()
  await page.getByRole('button', { name: `Options for ${ROUTE_PRINTER.name}`, exact: true }).first().click()
  await item(page, 'Connect locally').click()
}

test.describe('Connect locally when the secure name does not answer', () => {
  test('beside this browser: says the router blocks the name, offers the routes, and leads to no page of the printer’s own', async ({ page, context, account }) => {
    const pages: string[] = []
    context.on('page', p => pages.push(p.url()))
    await context.route(new RegExp(`^http://${IP.replace(/\./g, '\\.')}/`), route =>
      route.fulfill({ status: 200, contentType: 'text/html', body: '<title>printer</title>' }))
    await unresolvedName(page)
    const access = await start(page, account, true)
    await connectLocally(page)
    await expect(page.getByTestId('route-problem-line')).toContainText("Your network's router may be blocking the printer's secure address (DNS rebinding protection)")
    await expect(page.getByTestId('route-problem-detail')).toContainText("allow muonlan.net in the router's DNS rebind exceptions")
    await expect(page.getByTestId('route-choice-cloud')).toBeVisible()
    // KAN-14059: another try, and nothing that leads to the printer's own address.
    await expect(page.getByTestId('route-choice-retry')).toHaveText('Try again')
    await expect(page.getByTestId('route-problem').getByRole('link')).toHaveCount(0)
    // Nothing left this page by itself.
    await expect(page).toHaveURL(`${HOSTED}/?view=list`)
    expect(pages).toEqual([])
    await page.getByTestId('route-choice-retry').click()
    await expect(page.getByTestId('route-problem-line')).toContainText('DNS rebinding protection')
    expect(context.pages()).toHaveLength(1)
    if (access === 'native') await expectNoPlainChoice(page)
  })

  test('Auto: the click tries the secure name first, then carries on without leaving the page or signing in', async ({ page, context, account }) => {
    const asked: string[] = []
    await page.route(/^https:\/\/[a-z2-7]{20}\.muonlan\.net\/.*/, route => {
      asked.push(new URL(route.request().url()).pathname)
      return route.abort('namenotresolved')
    })
    const access = await start(page, account, true)
    await page.getByRole('link', { name: `Open ${ROUTE_PRINTER.name}`, exact: true }).first().click()
    await expect.poll(() => asked).toContain('/server/info')
    await expect(page.getByRole('heading', { name: /sign-in/i })).toHaveCount(0)
    expect(context.pages()).toHaveLength(1)
    if (access === 'native') await expectNoPlainChoice(page)
  })

  test('another network: "This printer isn\'t on your network", the other routes, and never the sign-in page', async ({ page, context, account }) => {
    const pages: string[] = []
    context.on('page', p => pages.push(p.url()))
    await unresolvedName(page)
    const access = await start(page, account, false)
    await connectLocally(page)
    await expect(page.getByTestId('route-problem-line')).toContainText("This printer isn't on your network")
    await expect(page.getByTestId('route-choice-cloud')).toBeVisible()
    await expect(page.getByTestId('route-choice-muon-local')).toHaveCount(0)
    await expect(page.getByRole('heading', { name: /sign-in/i })).toHaveCount(0)
    await expect(page.getByTestId('account-dialog')).toHaveCount(0)
    await expect(page).toHaveURL(`${HOSTED}/?view=list`)
    expect(pages).toEqual([])
    if (access === 'native') await expectNoPlainChoice(page)
  })

  test('local network access refused: that is the reason, with what allows it', async ({ page, account }) => {
    await unresolvedName(page)
    const access = await start(page, account, true, 'denied')
    await connectLocally(page)
    if (access === 'native') return expectBoxwoodFallback(page, 'local')
    await expect(page.getByTestId('route-problem-line')).toHaveText(`Your browser is set to keep control.e2e.test away from devices on your network, so it can't reach ${ROUTE_PRINTER.name}.`)
    await expect(page.getByTestId('route-problem-detail')).toContainText('Allow "Local network access" for control.e2e.test')
  })
})

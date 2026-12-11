/**
 * KAN-9809: Jack's list said Newt, he clicked it, and Smew opened. Two laptop hotspots both hand out 192.168.137.x, so
 * the address saved for Newt answered as another M1. Control asks the printer who it is before it shows anything: a
 * different printer is stopped with a plain line, and the printer that really lives there still opens.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready, goToAllPrinters } from '../fixtures'
import { MOCK_PORT } from '../ports'
import { PRESETS, usePrinter } from './printer'

test.use({ serviceWorkers: 'block' })

test.beforeEach(async ({ page }) => {
  // Only loopback printers exist in this fixture. Keep discovery from opening real LAN sockets.
  await page.route(/^http:\/\/(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/, route => route.abort('connectionrefused'))
  await page.route('**/muon/lan-printers.json', route => route.fulfill({ status: 404, body: '' }))
})

// The page's own printer is at A; the two saved printers share the address B (two hotspots, one 192.168.137.x).
const A = `http://localhost:${MOCK_PORT}`
const B = `http://127.0.0.1:${MOCK_PORT}`
const NEWT = { id: '78c8d690'.repeat(8), name: 'Newt EAD9' }
const SMEW = { id: '9f8e7d6c'.repeat(8), name: 'Smew 9F8E' }
const DIFFERENT = /This address now reaches a different printer/

const where = (page: Page) => page.evaluate(async () => {
  // Read the store module the app already loaded, without fetching a test-only module from Vite.
  const { default: store } = await import(/* @vite-ignore */ ['', 'src', 'store', 'index.ts'].join('/'))
  return { apiUrl: store.state.config.apiUrl as string, socketOpen: !!store.state.socket.open }
})

/** Waits for the page to be where it should, and on a failure says where it ended (CI logs carry no trace). */
async function settle (page: Page, expected: { apiUrl: string, socketOpen: boolean }, note = '') {
  await expect.poll(() => where(page)).toMatchObject(expected).catch(async error => {
    const text = await page.locator('body').innerText().catch(() => '')
    throw new Error(`${error.message}\nexpected: ${JSON.stringify(expected)} ${note}\nwhere: ${JSON.stringify(await where(page).catch(() => null))}\npage: ${text.slice(0, 600)}`)
  })
}

test('a click on Newt where Smew now answers stops with a plain line; Smew, saved at the same address, still opens', async ({ page }) => {
  // Whoever answers at the one address. It is Smew.
  let answering = SMEW
  await page.route(`${B}/server/muon/identity`, r => r.fulfill({
    json: { result: { name: answering.name.split(' ')[0].toLowerCase(), display: answering.name, endpoint_id: answering.id } },
    headers: { 'access-control-allow-origin': '*' }
  }))
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false, apiUrl: A })
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false, apiUrl: B })
  await page.goto('/')
  await ready(page)
  // Both are saved at the one address; the search found Smew there (the printer that really answers).
  await page.evaluate(async ([apiUrl, newt, smew]) => {
    const m = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'discovery.ts'].join('/'))
    // The fixture supplies the scan result. Stop and join any real sweep before installing it.
    m.abortSweep()
    m.discoveryState.finishedAt = Date.now()
    await m.discoverPrinters(false, { nearby: false })
    m.discoveryState.found = [{ host: new URL(apiUrl).host, aliases: [new URL(apiUrl).host], apiUrl, name: smew.name, endpointId: smew.id, link: { phase: 'unlinked' } }]
    const { default: store } = await import(/* @vite-ignore */ ['', 'src', 'store', 'index.ts'].join('/'))
    for (const p of [newt, smew]) store.state.config.instances.push({ name: p.name, apiUrl, socketUrl: apiUrl.replace(/^http/, 'ws') + '/websocket', active: false, endpointId: p.id })
    localStorage.setItem('appInstances', JSON.stringify(store.state.config.instances))
  }, [B, NEWT, SMEW])
  // The page is connected to A before anything is clicked, so a slow first connect on a busy runner is not mistaken
  // for a socket the refusal closed.
  await settle(page, { apiUrl: A, socketOpen: true }, 'before the click on Newt')
  await goToAllPrinters(page)
  await page.getByTestId('view-grid').click()

  // Two printers saved at one address are two tiles.
  const newt = page.getByRole('link', { name: `Open ${NEWT.name}`, exact: true })
  const smew = page.getByRole('link', { name: `Open ${SMEW.name}`, exact: true })
  await expect(newt).toBeVisible()
  await expect(smew).toBeVisible()

  await newt.click()
  await expect(page.getByText(DIFFERENT).first()).toBeVisible()
  // Smew's page is never shown, and the printer Fluidd was on is still the one connected.
  await settle(page, { apiUrl: A, socketOpen: true }, 'after the refused click on Newt')

  // The printer that is really there opens as itself.
  await smew.click()
  await settle(page, { apiUrl: B, socketOpen: true }, 'after the click on Smew')
  await expect(page.getByTestId('printer-switch').first()).toContainText(/Smew/i)

  // And when Newt is the one back at the address, Newt opens.
  answering = NEWT
  await goToAllPrinters(page)
  await page.getByTestId('view-grid').click()
  await page.getByRole('link', { name: `Open ${NEWT.name}`, exact: true }).click()
  await settle(page, { apiUrl: B, socketOpen: true }, 'after Newt is back at the address')
  await expect(page.getByText(DIFFERENT)).toHaveCount(0)
})

// cos, 10 Dec: a printer image with no /server/muon/identity (404: an older Moonraker such as Otter, Bradawl or Cutter) still
// opens exactly as before. Only a printer that says it is another one is stopped.
for (const status of [404, 401] as const) {
  test(`a printer whose identity read answers ${status} still opens, with no mismatch line`, async ({ page }) => {
    const identityUrl = `${B}/server/muon/identity`
    // Tag the open-time check by its redirect policy. Discovery also uses fetch, and its polling can overlap the click.
    await page.addInitScript(url => {
      const fetch = window.fetch.bind(window)
      window.fetch = (input, init) => fetch(input === url && init?.redirect === 'error' ? url + '?open-check' : input, init)
    }, identityUrl)
    await page.route(identityUrl, r => r.fulfill({
      status: 404, json: { error: { message: 'no' } }, headers: { 'access-control-allow-origin': '*' }
    }))
    await page.route(identityUrl + '?open-check', r => r.fulfill({
      status, json: { error: { message: 'no' } }, headers: { 'access-control-allow-origin': '*' }
    }))
    await usePrinter(page, PRESETS.idleHomed(), { ticks: false, apiUrl: A })
    await usePrinter(page, PRESETS.idleHomed(), { ticks: false, apiUrl: B })
    await page.goto('/')
    await ready(page)
    await page.evaluate(async ([apiUrl, newt]) => {
      const m = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'discovery.ts'].join('/'))
      // The fixture supplies the scan result. Stop and join any real sweep before installing it.
      m.abortSweep()
      m.discoveryState.finishedAt = Date.now()
      await m.discoverPrinters(false, { nearby: false })
      m.discoveryState.found = [{ host: new URL(apiUrl).host, aliases: [new URL(apiUrl).host], apiUrl, name: newt.name, endpointId: newt.id, link: { phase: 'unlinked' } }]
      const { default: store } = await import(/* @vite-ignore */ ['', 'src', 'store', 'index.ts'].join('/'))
      store.state.config.instances.push({ name: newt.name, apiUrl, socketUrl: apiUrl.replace(/^http/, 'ws') + '/websocket', active: false, endpointId: newt.id })
      localStorage.setItem('appInstances', JSON.stringify(store.state.config.instances))
    }, [B, NEWT])
    await settle(page, { apiUrl: A, socketOpen: true }, 'before the click on Newt')
    await goToAllPrinters(page)
    await page.getByTestId('view-grid').click()
    const check = page.waitForResponse(response => response.url() === identityUrl + '?open-check' && response.request().method() === 'GET')
    await page.getByRole('link', { name: `Open ${NEWT.name}`, exact: true }).click()
    expect((await check).status()).toBe(status)
    await settle(page, { apiUrl: B, socketOpen: true }, 'after the click on Newt')
    await expect(page.getByText(DIFFERENT)).toHaveCount(0)
  })
}

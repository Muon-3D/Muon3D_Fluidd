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

// The page's own printer is at A; the two saved printers share the address B (two hotspots, one 192.168.137.x).
const A = `http://localhost:${MOCK_PORT}`
const B = `http://127.0.0.1:${MOCK_PORT}`
const NEWT = { id: '78c8d690'.repeat(8), name: 'Newt EAD9' }
const SMEW = { id: '9f8e7d6c'.repeat(8), name: 'Smew 9F8E' }
const DIFFERENT = /This address now reaches a different printer/

/**
 * Where the page is, read from its own store with no module import (KAN-9809, KAN-9997): the first version of this read
 * the e2e helper (routeActions.ts) from inside the page, and on CI that evaluate threw for 15 s before the click
 * (`where: null`, develop run 48691461551, #770, #771) while the app itself was drawn and connected. The waits poll this
 * and nothing else.
 */
const where = (page: Page) => page.evaluate(() => {
  const vm = (document.querySelector('.v-application') as unknown as { __vue__?: { $store?: { state: { config: { apiUrl: string }, socket: { open: boolean } } } } } | null)?.__vue__
  const state = vm?.$store?.state
  return state ? { apiUrl: state.config.apiUrl, socketOpen: !!state.socket.open } : { apiUrl: null, socketOpen: false, noStore: true }
})

/**
 * What the page did, for a failure message only (KAN-9997): its errors, the requests still waiting, and its websockets. A run
 * that is stuck on "Connecting…" says nothing about why from the store alone.
 */
type Report = () => string
const watched = new WeakMap<Page, Report>()
function watchPage (page: Page) {
  const t0 = Date.now()
  const at = () => `+${Date.now() - t0}ms`
  const events: string[] = []
  const note = (line: string) => { if (events.length < 40) events.push(`${at()} ${line.slice(0, 200)}`) }
  const pending = new Map<unknown, { url: string, at: number }>()
  page.on('pageerror', error => note(`pageerror ${error.message}`))
  page.on('console', message => { if (message.type() === 'error' || message.type() === 'warning') note(`console.${message.type()} ${message.text()}`) })
  page.on('request', request => pending.set(request, { url: `${request.method()} ${request.url()}`, at: Date.now() }))
  page.on('requestfinished', request => pending.delete(request))
  page.on('requestfailed', request => { pending.delete(request); note(`requestfailed ${request.url()} ${request.failure()?.errorText ?? ''}`) })
  page.on('framenavigated', frame => { if (frame === page.mainFrame()) note(`navigated ${frame.url()}`) })
  page.on('websocket', socket => {
    note(`websocket open ${socket.url()}`)
    socket.on('close', () => note(`websocket close ${socket.url()}`))
    socket.on('socketerror', error => note(`websocket error ${socket.url()} ${error}`))
  })
  watched.set(page, () => {
    const waiting = [...pending.values()].filter(r => !/\/(?:@vite|@fs)\/client|\/__vite_ping/.test(r.url)).map(r => `${Date.now() - r.at}ms ${r.url.slice(0, 120)}`)
    return `waiting requests: ${waiting.length ? waiting.slice(0, 12).join(' | ') : 'none'}\nevents: ${events.length ? events.join(' | ') : 'none'}`
  })
}

/**
 * For a failure message only: where the page is, with the open error and route from the e2e helper. Never throws and
 * never waits long, and a read that fails says why (a reload during the read, a stalled import) instead of being null.
 */
async function describePage (page: Page) {
  const read = page.evaluate(async () => {
    const vm = (document.querySelector('.v-application') as unknown as { __vue__?: { $store?: { state: { config: { apiUrl: string }, socket: { open: boolean } } } } } | null)?.__vue__
    const state = vm?.$store?.state
    const base = state ? { apiUrl: state.config.apiUrl, socketOpen: !!state.socket.open } : { apiUrl: null, socketOpen: false, noStore: true }
    try {
      const m = await import(/* @vite-ignore */ ['', 'e2e', 'fakes', 'routeActions.ts'].join('/'))
      const { error, switching, mode } = m.where()
      return { ...base, error, switching, mode }
    } catch (e) {
      return { ...base, helperError: String(e) }
    }
  }).catch(e => ({ evaluateError: String(e) }))
  const timeout = new Promise<{ evaluateError: string }>(resolve => setTimeout(() => resolve({ evaluateError: 'no answer in 3 s' }), 3000))
  const where = await Promise.race([read, timeout])
  const text = await Promise.race([page.locator('body').innerText().catch(e => `(page text failed: ${String(e)})`), new Promise<string>(resolve => setTimeout(() => resolve('(page text: no answer in 3 s)'), 3000))])
  return `where: ${JSON.stringify(where)}\n${watched.get(page)?.() ?? 'no watcher'}\npage: ${text.slice(0, 600)}`
}

/** Waits for the page to be where it should, and on a failure says where it ended (CI logs carry no trace). */
async function settle (page: Page, expected: { apiUrl: string, socketOpen: boolean }, note = '') {
  await expect.poll(() => where(page)).toMatchObject(expected).catch(async error => {
    throw new Error(`${error.message}\nexpected: ${JSON.stringify(expected)} ${note}\n${await describePage(page)}`)
  })
}

test('a click on Newt where Smew now answers stops with a plain line; Smew, saved at the same address, still opens', async ({ page }) => {
  watchPage(page)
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
    for (let n = 0; n < 300 && m.discoveryState.scanning; n++) await new Promise(resolve => setTimeout(resolve, 100))
    m.discoveryState.found = [{ host: new URL(apiUrl).host, aliases: [new URL(apiUrl).host], apiUrl, name: smew.name, endpointId: smew.id, link: { phase: 'unlinked' } }]
    m.discoveryState.finishedAt = Date.now()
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
    // Control's check is the one raw `fetch` read of the printer's identity before it opens it: that read gets `status`.
    // The page's own later reads (its client, XHR) get a plain 404: a 401 given to those would be the printer asking for
    // a sign-in, which is the page's usual behaviour and not what this proves. Which read comes first on a busy runner is
    // not ours to rely on, so the answer follows the kind of request, not the order.
    // Only a fetch GET after the click can be the check (a search before it may read the printer too), and what it was
    // served is recorded: the test fails if the check never got `status`, so it cannot pass as a plain 404 test.
    watchPage(page)
    let asked = 0
    let clicked = false
    let served: number | null = null
    await page.route(`${B}/server/muon/identity`, r => {
      const isCheck = clicked && served === null && r.request().resourceType() === 'fetch' && r.request().method() === 'GET'
      if (r.request().method() === 'GET') asked++
      if (isCheck) served = status
      return r.fulfill({ status: isCheck ? status : 404, json: { error: { message: 'no' } }, headers: { 'access-control-allow-origin': '*' } })
    })
    await usePrinter(page, PRESETS.idleHomed(), { ticks: false, apiUrl: A })
    await usePrinter(page, PRESETS.idleHomed(), { ticks: false, apiUrl: B })
    await page.goto('/')
    await ready(page)
    await page.evaluate(async ([apiUrl, newt]) => {
      const m = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'discovery.ts'].join('/'))
      for (let n = 0; n < 300 && m.discoveryState.scanning; n++) await new Promise(resolve => setTimeout(resolve, 100))
      m.discoveryState.found = [{ host: new URL(apiUrl).host, aliases: [new URL(apiUrl).host], apiUrl, name: newt.name, endpointId: newt.id, link: { phase: 'unlinked' } }]
      m.discoveryState.finishedAt = Date.now()
      const { default: store } = await import(/* @vite-ignore */ ['', 'src', 'store', 'index.ts'].join('/'))
      store.state.config.instances.push({ name: newt.name, apiUrl, socketUrl: apiUrl.replace(/^http/, 'ws') + '/websocket', active: false, endpointId: newt.id })
      localStorage.setItem('appInstances', JSON.stringify(store.state.config.instances))
    }, [B, NEWT])
    await settle(page, { apiUrl: A, socketOpen: true }, 'before the click on Newt')
    await goToAllPrinters(page)
    await page.getByTestId('view-grid').click()
    clicked = true
    await page.getByRole('link', { name: `Open ${NEWT.name}`, exact: true }).click()
    // On a failure say where the page ended up, so a CI log alone shows it.
    await expect.poll(() => where(page)).toMatchObject({ apiUrl: B, socketOpen: true }).catch(async error => {
      throw new Error(`${error.message}\nreads asked: ${asked}\n${await describePage(page)}`)
    })
    // Control's check really was asked, and really was told `status`.
    expect(served).toBe(status)
    await expect(page.getByText(DIFFERENT)).toHaveCount(0)
  })
}

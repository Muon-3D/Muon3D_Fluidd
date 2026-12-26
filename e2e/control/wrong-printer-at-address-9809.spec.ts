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

/**
 * Nothing in these tests is on a real LAN, but Control's sweep (discovery.ts) asks hundreds of private addresses a minute
 * after the page loads. On a CI runner nothing answers them: each is a connection attempt that hangs, and Chrome keeps the
 * socket slots of those attempts (limit 256 in all) for the length of a connect timeout even after the page has given up
 * on them. The page's own requests to the printer at 127.0.0.1 then queue behind them with no answer: the traces of
 * runs 48798855960 and 48804968798 show every request to the printer's address after the click (dev_mode, openapi.json,
 * database/item, objects/query) never answered, and the sweep before it having run 26 s. KAN-2703 met the same in the route
 * specs (e2e/fakes/routes.ts), which keep the sweep inside Playwright. Here it is refused at once (nothing needs it to hang),
 * so it never leaves the browser, never holds a socket, and is over in a moment instead of half a minute. KAN-10103.
 */
async function holdTheLan (page: Page) {
  await page.route(/^http:\/\/(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/, route => route.abort('connectionrefused').catch(() => {}))
}

// The page's own printer is at A; the two saved printers share the address B (two hotspots, one 192.168.137.x).
const A = `http://localhost:${MOCK_PORT}`
const B = `http://127.0.0.1:${MOCK_PORT}`
const NEWT = { id: '78c8d690'.repeat(8), name: 'Newt EAD9' }
const SMEW = { id: '9f8e7d6c'.repeat(8), name: 'Smew 9F8E' }
const DIFFERENT = /This address now reaches a different printer/

/**
 * Where the page is: the address it is on and whether its socket is open, read from Control's own store (a module the page
 * has already loaded, so the import is answered from the page and asks vite for nothing). This used to import the e2e
 * helper (e2e/fakes/routeActions.ts) into the page: a module the page never loads itself, so it was asked of vite in the
 * middle of the test, and on CI that one request was never answered (the trace of run 48791740420 ends with it still
 * pending after 60 s, `where: null`, with the page drawn and connected). KAN-10103.
 */
const where = (page: Page) => page.evaluate(async () => {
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
  await holdTheLan(page)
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
    m.abortSweep()
    for (let n = 0; n < 50 && m.discoveryState.scanning; n++) await new Promise(resolve => setTimeout(resolve, 100))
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
// KAN-12442, 22 Dec: a 401 there is different. Any device handed the address can answer it, and it was read as this
// printer's sign-in, so at a plain address it no longer opens. (At a secure name the certificate says who answers.)
for (const status of [404, 401] as const) {
  test(`a printer whose identity read answers ${status} ${status === 404 ? 'still opens' : 'is not opened, and that is said'}, with no mismatch line`, async ({ page }) => {
    await holdTheLan(page)
    // Control's check is the one raw `fetch` read of the printer's identity before it opens it: that read gets `status`.
    // The page's own later reads (its client, XHR) get a plain 404: a 401 given to those would be the printer asking for
    // a sign-in, which is the page's usual behaviour and not what this proves. Which read comes first on a busy runner is
    // not ours to rely on, so the answer follows the kind of request, not the order.
    // Only a fetch GET after the click can be the check (a search before it may read the printer too), and what it was
    // served is recorded: the test fails if the check never got `status`, so it cannot pass as a plain 404 test.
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
      m.abortSweep()
      for (let n = 0; n < 50 && m.discoveryState.scanning; n++) await new Promise(resolve => setTimeout(resolve, 100))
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
    if (status === 401) {
      await expect(page.getByText(`won't say it is ${NEWT.name}`)).toBeVisible()
      expect(await where(page)).toMatchObject({ apiUrl: A })
      expect(served).toBe(status)
      await expect(page.getByText(DIFFERENT)).toHaveCount(0)
      return
    }
    // On a failure say where the page ended up, so a CI log alone shows it.
    await expect.poll(() => where(page)).toMatchObject({ apiUrl: B, socketOpen: true }).catch(async error => {
      throw new Error(`${error.message}\nwhere: ${JSON.stringify(await where(page))}\nreads asked: ${asked}\npage: ${(await page.locator('body').innerText()).slice(0, 600)}`)
    })
    // Control's check really was asked, and really was told `status`.
    expect(served).toBe(status)
    await expect(page.getByText(DIFFERENT)).toHaveCount(0)
  })
}

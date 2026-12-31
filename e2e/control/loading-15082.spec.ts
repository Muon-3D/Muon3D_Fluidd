import { expect, ready, test } from '../fixtures'
import { HOTSPOT, MALLOW_ID, NewPrinter, SETUP, printerAnswersAt, servedByNewPrinter } from './new-printer-fake'
import { headerStop } from './stop-press'

test.use({ signedIn: false, serviceWorkers: 'block' })

function mallow (finished: boolean) {
  const printer = new NewPrinter()
  printer.ask({ who: 'phone', method: 'POST', path: `${SETUP}/language`, args: { code: 'en', rev: 1 } })
  if (finished) printer.ask({ who: 'phone', method: 'POST', path: `${SETUP}/finish`, args: { rev: 2 } })
  printer.press()
  if (!finished) {
    Object.assign(printer.doc, {
      cursor: 'ready', op: { kind: 'ready_item', item: 'self_test', id: 'op_1', started: 1, phase: 'running', progress: null }
    })
  }
  return printer
}

for (const dropped of [true, false]) {
  test(`KAN-15082: the header stays through a change of connection ${dropped ? 'after a drop during a print' : 'to a better address'}`, async ({ page }) => {
    const { printer, drop } = await servedByNewPrinter(page, mallow(true))
    const lan = 'http://192.168.1.37'
    const atLan = await printerAnswersAt(page, lan, printer, { via: 'lan', serves: false })
    await page.goto(HOTSPOT)
    await ready(page)
    await expect(page).toHaveURL(`${HOTSPOT}/mallow-8a7f`)
    await expect.poll(() => page.evaluate(async () => {
      const { default: store } = await import(/* @vite-ignore */ ['', 'src', 'store', 'index.ts'].join('/'))
      return store.state.printer.printer.print_stats?.state
    })).toBe('printing')
    const stop = headerStop(page)
    await expect(stop).toBeVisible()
    if (dropped) {
      drop()
      await expect(page.getByTestId('connection-reconnecting')).toBeVisible()
      await expect(stop).toBeVisible()
    }
    // Control's own move to the same printer's address on the LAN, where the connection takes its time to open.
    const open = atLan.hold()
    const moved = page.evaluate(async ({ apiUrl, id }) => {
      const { activateLocalPrinter } = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'activate.ts'].join('/'))
      return activateLocalPrinter({ name: 'Mallow', apiUrl, socketUrl: apiUrl.replace(/^http/, 'ws') + '/websocket', active: true, endpointId: id }, id)
    }, { apiUrl: lan, id: MALLOW_ID })
    await expect(page.getByTestId('connection-connecting')).toBeVisible()
    const stops = () => printer.asked.filter(a => a.path === '/printer/emergency_stop').length
    const before = stops()
    await stop.click({ timeout: 3000 })
    await expect.poll(stops).toBeGreaterThan(before)
    await expect(page.getByTestId('stop-notice')).toBeVisible()
    await expect(page.getByTestId('connection-connecting')).toBeVisible()
    open()
    expect(await moved).toBe(true)
    await expect(page.getByTestId('connection-connecting')).toHaveCount(0)
    await expect(stop).toBeVisible()
  })
}

test('KAN-15082: another printer opened from an open one has no stop in the header until its own page stands', async ({ page }) => {
  const { printer } = await servedByNewPrinter(page, mallow(true))
  const oak = { name: 'Oak', apiUrl: 'http://192.168.1.38', socketUrl: 'ws://192.168.1.38/websocket', active: false, endpointId: '0a1b2c3d'.repeat(8), mdnsHost: 'muon-oak-1a2b.local' }
  const atOak = await printerAnswersAt(page, oak.apiUrl, printer, { via: 'lan', serves: false })
  await page.route(`${oak.apiUrl}/server/muon/identity`, route => route.fulfill({
    json: { result: { name: 'Oak', display: 'Oak', derived_name: 'oak', suffix: '1a2b', endpoint_id: oak.endpointId, setup: 'complete' } },
    headers: { 'access-control-allow-origin': '*' }
  }))
  await page.addInitScript(saved => { localStorage.appInstances ??= JSON.stringify([saved]) }, oak)
  await page.goto(HOTSPOT)
  await ready(page)
  await expect(headerStop(page)).toBeVisible()
  const open = atOak.hold()
  // Every frame of the opening: what stands, and whether the stop is in the header.
  await page.evaluate(async () => {
    const seen = (window as never as { __seen: string[] }).__seen = []
    const look = () => {
      const shown = (id: string) => !!document.querySelector(`[data-tid="${id}"]`)
      const now = [location.pathname, shown('printer-opening') || shown('connection-connecting') ? 'loading' : 'page', shown('header-stop') ? 'stop' : 'no stop'].join(', ')
      if (seen[seen.length - 1] !== now) seen.push(now)
      requestAnimationFrame(look)
    }
    const { default: router } = await import(/* @vite-ignore */ ['', 'src', 'router', 'index.ts'].join('/'))
    await router.push('/oak-1a2b')
    look()
  })
  await expect(page.getByTestId('connection-connecting')).toBeVisible()
  await expect(headerStop(page)).toHaveCount(0)
  open()
  await expect(headerStop(page)).toBeVisible()
  await expect(page.getByTestId('connection-connecting')).toHaveCount(0)
  expect(await page.evaluate(() => (window as never as { __seen: string[] }).__seen)).toEqual(['/oak-1a2b, loading, no stop', '/oak-1a2b, page, stop'])
})

for (const finished of [true, false]) {
  test(`KAN-15082: the header while connecting from ${finished ? 'a completed set-up' : 'Open printer page'}`, async ({ page }) => {
    const { hold } = await servedByNewPrinter(page, mallow(finished))
    let open = hold()
    await page.goto(`${HOTSPOT}/setup`)
    if (!finished) await page.getByTestId('setup-moving-open').click()
    await expect(page).toHaveURL(`${HOTSPOT}/mallow-8a7f`, { timeout: 30_000 })
    await ready(page)
    await expect(page.getByTestId('connection-connecting')).toBeVisible()
    await headerStop(page).click({ trial: true, timeout: 3000 })
    open()
    await expect(page.getByTestId('connection-connecting')).toHaveCount(0)
    await expect(headerStop(page)).toBeVisible()
    // The next load of the same page is any other: a loading page, and the stop with the printer's page.
    open = hold()
    await page.reload()
    await ready(page)
    await expect(page.getByTestId('connection-connecting')).toBeVisible()
    await expect(headerStop(page)).toHaveCount(0)
    open()
    await expect(headerStop(page)).toBeVisible()
    await expect(page.getByTestId('connection-connecting')).toHaveCount(0)
  })
}

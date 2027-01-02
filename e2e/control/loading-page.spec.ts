import { expect, ready, test } from '../fixtures'
import { listed, PRINTER } from '../connections/printer'
import { HOTSPOT, MALLOW_ID, NewPrinter, SETUP, WEB, controlOnTheWeb, printerAnswersAt, servedByNewPrinter } from './new-printer-fake'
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
  test(`the header stays through a change of connection ${dropped ? 'after a drop during a print' : 'to a better address'}`, async ({ page }) => {
    const { printer, drop } = await servedByNewPrinter(page, mallow(true))
    const lan = 'http://192.168.1.37'
    const atLan = await printerAnswersAt(page, lan, printer, { via: 'lan', serves: false })
    await page.route(lan + '/server/database/item?namespace=fluidd', route => route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: { result: { namespace: 'fluidd', value: { uiSettings: { general: { locale: 'de' } } } } }
    }))
    await page.goto(HOTSPOT)
    await ready(page)
    await expect(page).toHaveURL(`${HOTSPOT}/mallow-8a7f`)
    await expect.poll(() => page.evaluate(async () => {
      const { default: store } = await import(/* @vite-ignore */ ['', 'src', 'store', 'index.ts'].join('/'))
      return store.state.printer.printer.print_stats?.state
    })).toBe('printing')
    const stop = headerStop(page)
    await expect(stop).toBeVisible()
    expect(await page.evaluate(async () => {
      const { default: store } = await import(/* @vite-ignore */ ['', 'src', 'store', 'index.ts'].join('/'))
      await store.dispatch('config/onLocaleChange', 'fr')
      const { default: i18n } = await import(/* @vite-ignore */ ['', 'src', 'plugins', 'i18n.ts'].join('/'))
      return i18n.locale
    })).toBe('fr')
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
    await expect.poll(() => page.evaluate(async () => {
      const { default: i18n } = await import(/* @vite-ignore */ ['', 'src', 'plugins', 'i18n.ts'].join('/'))
      return i18n.locale
    })).toBe('de')
    await expect(stop).toBeVisible({ timeout: 1500 })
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

test('another printer opened from an open one has no stop in the header until its own page stands', async ({ page }) => {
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
      const shown = (id: string) => !!document.querySelector(`[data-tid="${id}"]:not([inert])`)
      const now = [location.pathname, shown('printer-opening') || shown('connection-connecting') ? 'loading' : 'page', shown('header-stop') ? 'stop' : 'no stop'].join(', ')
      if (seen[seen.length - 1] !== now) seen.push(now)
      requestAnimationFrame(look)
    }
    const { default: router } = await import(/* @vite-ignore */ ['', 'src', 'router', 'index.ts'].join('/'))
    await router.push('/oak-1a2b')
    requestAnimationFrame(look)
  })
  await expect(page.getByTestId('connection-connecting')).toBeVisible()
  await expect(headerStop(page)).toHaveCount(0)
  open()
  await expect(headerStop(page)).toBeVisible()
  await expect(page.getByTestId('connection-connecting')).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => (window as never as { __seen: string[] }).__seen)).toEqual(['/oak-1a2b, loading, no stop', '/oak-1a2b, page, stop'])
})

for (const finished of [true, false]) {
  test(`the header while connecting from ${finished ? 'a completed set-up' : 'Open printer page'}`, async ({ page }) => {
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

test('Open printer page from hosted setup keeps the stop during the in-app switch', async ({ page }) => {
  const apiUrl = 'https://' + PRINTER.secure
  const saved = { name: 'Mallow', mdnsHost: 'muon-mallow-8a7f.local', active: false, endpointId: MALLOW_ID, apiUrl, socketUrl: 'wss://' + PRINTER.secure + '/websocket' }
  const { hold } = await printerAnswersAt(page, apiUrl, mallow(false), { via: 'lan', serves: false })
  await listed(page, { printer_id: MALLOW_ID, name: 'Mallow · 8A7F', local_addrs: [] })
  await controlOnTheWeb(page)
  await page.addInitScript(instance => {
    localStorage.appInstances = JSON.stringify([instance])
    Object.defineProperty(navigator, 'bluetooth', { value: undefined })
  }, saved)
  const open = hold()
  await page.goto(WEB + '/printers/new/8a7f')
  await ready(page)
  const started = await page.evaluate(() => performance.timeOrigin)
  await page.getByTestId('setup-moving-open').click()
  await expect(page).toHaveURL(WEB + '/mallow-8a7f')
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(started)
  await expect(page.getByTestId('connection-connecting')).toBeVisible()
  await headerStop(page).click({ trial: true, timeout: 1500 })
  open()
  await expect(page.getByTestId('connection-connecting')).toHaveCount(0)
  await expect(headerStop(page)).toBeVisible()
})

type Slot = { x: number, y: number, width: number, height: number }
interface Trace {
  faults: string[]
  hidden: number
  visible: number
  started?: number
  shown?: number
  dialogTop?: number
  pressed: number
  sends: number[]
}

declare global {
  interface Window { loadingTrace: Trace }
}

// Record from the first header frame. The slot is the real button's box on the same page before reload.
function watchHeader (slot: Slot) {
  const trace: Trace = window.loadingTrace = { faults: [], hidden: 0, visible: 0, pressed: 0, sends: [] }
  const controls = 'button, a[href], input, select, textarea, [role="button"], [tabindex="0"]'
  const positions = new Map<string, string>()
  const fail = (reason: string) => {
    if (trace.faults.length < 5) trace.faults.push(reason)
  }
  const frame = () => {
    requestAnimationFrame(frame)
    const bar = document.querySelector('.app-header')
    if (!bar || !location.pathname.startsWith('/mallow-')) return
    trace.started ??= performance.now()
    const stop = bar.querySelector('[data-tid="header-stop"]')
    if (!stop) return fail('missing button')
    const box = stop.getBoundingClientRect()
    if (Math.abs(box.x - slot.x) > 1 || Math.abs(box.y - slot.y) > 1 || Math.abs(box.width - slot.width) > 1) fail('stop moved')
    const visible = getComputedStyle(stop).visibility === 'visible'
    if (visible) {
      trace.shown ??= performance.now()
      trace.visible++
    } else {
      if (trace.visible) fail('stop disappeared')
      if (!stop.matches('[inert][aria-hidden="true"][tabindex="-1"]')) fail('hidden stop accessible')
      trace.hidden++
    }
    for (const control of bar.querySelectorAll(controls)) {
      if (stop.contains(control)) continue
      const r = control.getBoundingClientRect()
      if (!r.width || !r.height) continue
      const id = control.getAttribute('data-tid') ?? control.tagName
      if (r.right > box.left && r.left < box.right && r.bottom > box.top && r.top < box.bottom) fail(id + ' overlaps')
      if (['notices-bell', 'account', 'topbar-more'].includes(id)) {
        const box = [r.x, r.y, r.width, r.height].join(',')
        if (positions.has(id) && positions.get(id) !== box) fail(id + ' moved from ' + positions.get(id) + ' to ' + box)
        positions.set(id, box)
      }
    }
    const dialog = document.querySelector('.v-dialog--active')?.closest('.v-dialog__content')
    if (dialog) {
      const top = dialog.getBoundingClientRect().top
      if (top < bar.getBoundingClientRect().bottom - 1) fail('dialog overlaps header')
      if (trace.dialogTop !== undefined && trace.dialogTop !== top) fail('dialog moved')
      trace.dialogTop = top
    }
    if (document.getElementById('muon-loader')) return
    if (visible) {
      const hit = document.elementFromPoint(slot.x + slot.width / 2, slot.y + slot.height / 2)
      if (!stop.contains(hit)) fail('stop covered')
      return
    }
    for (const x of [slot.x + 1, slot.x + slot.width / 2, slot.x + slot.width - 1]) {
      for (const y of [slot.y + 1, slot.y + slot.height / 2, slot.y + slot.height - 1]) {
        const hit = document.elementFromPoint(x, y)
        if (!bar.contains(hit) || hit?.closest(controls)) fail('unexpected hit at ' + x + ',' + y)
      }
    }
  }
  requestAnimationFrame(frame)
}

for (const width of [320, 390, 1280]) {
  for (const why of ['connected', 'timeout', 'shortcut', ...(width === 1280 ? ['200% text'] : [])]) {
    test(`empty stop space at ${width}px until ${why}`, async ({ page, isMobile, account }) => {
      test.skip(isMobile !== (width < 600), 'Match the device to the viewport')
      await page.setViewportSize({ width, height: 844 })
      const { hold, printer } = await servedByNewPrinter(page, mallow(true))
      if (why === '200% text') {
        await page.addInitScript(() => {
          document.addEventListener('DOMContentLoaded', () => {
            const style = document.createElement('style')
            style.textContent = `
              .header-stop__label, .muon-account__initials, .suite__product { font-size: 26px !important }
              .printer-switch__name, .suite__mark { font-size: 30px !important }
              .printer-switch__status { font-size: 24px !important }
              .app-header__cmd { font-size: 28px !important }
            `
            document.head.appendChild(style)
          })
        })
      }
      await page.goto(HOTSPOT)
      await ready(page)
      const stop = page.getByTestId('header-stop')
      await expect(stop).toBeVisible()
      await page.evaluate(() => document.fonts.ready.then(() => {}))
      const slot = (await stop.boundingBox())!
      if (why === '200% text') expect(slot.width).toBeGreaterThan(186)
      const open = hold()
      await page.addInitScript(watchHeader, slot)
      await page.reload()
      await ready(page)
      const connecting = page.getByTestId('connection-connecting')
      await expect(connecting).toBeVisible()
      await expect(stop).toBeHidden()
      if (why === 'timeout' || why === '200% text') {
        // Keep the account bell present on both sides of the deadline, even with no printer connection.
        await page.evaluate(async account => {
          const { cloudState } = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'state.ts'].join('/'))
          cloudState.account = account
        }, account.account)
        await expect(page.getByTestId('notices-bell')).toBeVisible()
        if (!isMobile) await expect(page.getByTestId('account')).toBeVisible()
      } else if (!isMobile) await expect(page.getByTestId('topbar-more')).toBeVisible()
      const stops = () => printer.asked.filter(a => a.path === '/printer/emergency_stop')
      const press = () => isMobile
        ? page.touchscreen.tap(slot.x + slot.width / 2, slot.y + slot.height / 2)
        : page.mouse.click(slot.x + slot.width / 2, slot.y + slot.height / 2)
      await press()
      await expect(page.locator('.menuable__content__active, .v-dialog--active')).toHaveCount(0)
      expect(stops()).toHaveLength(0)
      await page.evaluate(() => {
        const app = (document.querySelector('.v-application') as any).__vue__
        app.$confirm('Continue?', { title: 'A question' })
      })
      const dialog = page.locator('.v-dialog--active')
      await expect(dialog).toBeVisible()
      await expect.poll(() => page.evaluate(() => window.loadingTrace.dialogTop)).toBeGreaterThan(0)
      await press()
      await expect(dialog).toBeVisible()
      await expect(stop).toBeHidden()
      expect(stops()).toHaveLength(0)

      if (why === 'connected' || why === '200% text') open()
      if (why === 'shortcut') {
        await page.evaluate(async () => {
          const { onStopPressed } = await import(/* @vite-ignore */ ['', 'src', 'services', 'print-start', 'interrupt.ts'].join('/'))
          const { stopRoutes } = await import(/* @vite-ignore */ ['', 'src', 'services', 'control', 'stop-ways.ts'].join('/'))
          const trace = window.loadingTrace
          onStopPressed(() => { trace.pressed++ })
          const ways = stopRoutes.ways
          stopRoutes.ways = (target: unknown) => {
            // Count the initial dispatch. An id learned later can add a filtered set of extra ways.
            stopRoutes.ways = ways
            return ways(target).map((way: any) => {
              const i = trace.sends.push(0) - 1
              return { ...way, send: (...args: unknown[]) => { trace.sends[i]++; return way.send(...args) } }
            })
          }
        })
        await page.keyboard.press('Control+Shift+E')
        await expect(stop).toBeVisible({ timeout: 1500 })
        await expect(page.getByTestId('stop-notice')).toBeVisible()
        await expect.poll(() => stops().length).toBeGreaterThan(0)
        const trace = await page.evaluate(() => window.loadingTrace)
        expect(trace.pressed).toBe(1)
        expect(trace.sends.length).toBeGreaterThanOrEqual(2)
        expect(trace.sends.every(n => n > 0)).toBe(true)
      }
      await expect(stop).toBeVisible({ timeout: 21_000 })
      await expect.poll(() => page.evaluate(() => window.loadingTrace.visible)).toBeGreaterThan(2)
      if (why === 'connected' || why === '200% text') {
        await expect(connecting).toHaveCount(0)
        await expect(page.getByTestId('notices-bell')).toBeVisible()
      } else await expect(connecting).toBeVisible()
      if (why === 'timeout') {
        const elapsed = await page.evaluate(() => window.loadingTrace.shown! - window.loadingTrace.started!)
        expect(elapsed).toBeGreaterThan(19_000)
        expect(elapsed).toBeLessThan(21_000)
        await expect(page.getByTestId('notices-bell')).toBeVisible()
        if (!isMobile) await expect(page.getByTestId('account')).toBeVisible()
      }
      if (why !== 'shortcut') {
        await expect(dialog).toBeVisible()
        expect(stops()).toHaveLength(0)
      }
      if (why === 'timeout') {
        await page.evaluate(async () => {
          const { default: router } = await import(/* @vite-ignore */ ['', 'src', 'router', 'index.ts'].join('/'))
          const { printerPagesState } = await import(/* @vite-ignore */ ['', 'src', 'services', 'printer-pages', 'index.ts'].join('/'))
          const alias = 'mallow-renamed-8a7f'
          printerPagesState.aliases = { ...printerPagesState.aliases, [alias]: router.currentRoute.params.printer }
          await router.replace('/' + alias)
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        })
        await expect(connecting).toBeVisible()
        await expect(stop).toBeVisible({ timeout: 1000 })
      }
      const trace = await page.evaluate(() => window.loadingTrace)
      expect(trace.hidden).toBeGreaterThan(0)
      expect(trace.dialogTop).toBeGreaterThan(0)
      expect(trace.faults).toEqual([])
      open()
    })
  }
}

test('a first token refusal asks for sign-in', async ({ page }) => {
  await servedByNewPrinter(page, mallow(true))
  await page.route(`${HOTSPOT}/access/oneshot_token*`, route => route.fulfill({ status: 401, json: {} }))
  await page.goto(HOTSPOT)
  await ready(page)
  await expect(page.getByTestId('connection-unreachable')).toContainText('Mallow asks for a sign-in')
  await expect(headerStop(page)).toBeVisible()
})

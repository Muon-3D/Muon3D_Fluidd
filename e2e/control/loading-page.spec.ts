import type { Page } from '@playwright/test'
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
      // Only on this page: the store's own change would save it on the printer that all tests share.
      const { default: i18n, loadLocaleMessagesAsync } = await import(/* @vite-ignore */ ['', 'src', 'plugins', 'i18n.ts'].join('/'))
      await loadLocaleMessagesAsync('fr')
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

const oak = {
  name: 'Oak Workshop West Assembly Room',
  apiUrl: 'http://192.168.1.38',
  socketUrl: 'ws://192.168.1.38/websocket',
  active: false,
  endpointId: '0a1b2c3d'.repeat(8),
  mdnsHost: 'muon-oak-workshop-west-assembly-room-1a2b.local'
}
const oakPath = '/oak-workshop-west-assembly-room-1a2b'

async function oakAnswersAt (page: Page, printer: NewPrinter, address: string) {
  const atOak = await printerAnswersAt(page, address, printer, { via: 'lan', serves: false })
  await page.route(`${address}/server/muon/identity`, route => route.fulfill({
    json: { result: { name: oak.name, display: oak.name, derived_name: oakPath.slice(1, -5), suffix: '1a2b', endpoint_id: oak.endpointId, setup: 'complete' } },
    headers: { 'access-control-allow-origin': '*' }
  }))
  return atOak
}

async function savedOak (page: Page, printer: NewPrinter) {
  const atOak = await oakAnswersAt(page, printer, oak.apiUrl)
  await page.addInitScript(saved => { localStorage.appInstances ??= JSON.stringify([saved]) }, oak)
  return atOak
}

test('a switch to another printer hides the stop while it only connects', async ({ page }) => {
  const { printer } = await servedByNewPrinter(page, mallow(true))
  const atOak = await savedOak(page, printer)
  await page.goto(HOTSPOT)
  await ready(page)
  await expect(headerStop(page)).toBeVisible()
  const open = atOak.hold()
  await page.evaluate(async path => {
    const { default: router } = await import(/* @vite-ignore */ ['', 'src', 'router', 'index.ts'].join('/'))
    await router.push(path)
  }, oakPath)
  await expect(page.getByTestId('connection-try-again')).toBeVisible()
  await expect(page.getByTestId('header-stop')).toBeHidden()
  await expect(page.getByTestId('header-stop')).toHaveAttribute('inert', /^(inert)?$/)
  open()
  await expect(page.getByTestId('connection-connecting')).toHaveCount(0)
  await expect(headerStop(page)).toBeVisible()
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
    // The setup handoff applies only to the first load.
    open = hold()
    await page.reload()
    await ready(page)
    await expect(page.getByTestId('connection-connecting')).toBeVisible()
    await expect(page.getByTestId('connection-try-again')).toBeVisible()
    // An unfinished set-up offers its link above the page, so the stop stands beside it.
    if (finished) await expect(page.getByTestId('header-stop')).toBeHidden()
    else {
      await expect(page.getByTestId('setup-line-finish')).toBeVisible()
      await expect(headerStop(page)).toBeVisible()
    }
    open()
    await expect(page.getByTestId('connection-connecting')).toHaveCount(0)
    await expect(headerStop(page)).toBeVisible()
  })
}

async function hostedMallow (page: Page, finished: boolean, second?: true | typeof oak) {
  const other = second === true ? oak : second
  const apiUrl = 'https://' + PRINTER.secure
  const saved = { name: 'Mallow', mdnsHost: 'muon-mallow-8a7f.local', active: false, endpointId: MALLOW_ID, apiUrl, socketUrl: 'wss://' + PRINTER.secure + '/websocket' }
  const { hold } = await printerAnswersAt(page, apiUrl, mallow(finished), { via: 'lan', serves: false })
  await listed(page, { printer_id: MALLOW_ID, name: 'Mallow · 8A7F', local_addrs: [] })
  await controlOnTheWeb(page)
  await page.addInitScript(instances => {
    localStorage.appInstances ??= JSON.stringify(instances)
    Object.defineProperty(navigator, 'bluetooth', { value: undefined })
  }, other ? [other, saved] : [saved])
  return hold
}

test('Open printer page from hosted setup keeps the stop during the in-app switch', async ({ page }) => {
  const hold = await hostedMallow(page, false)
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
  interface Window {
    loadingTrace: Trace
    ordinaryLoad: { connecting: number, early: number, ready: number }
  }
}

// Installed before the application starts and again by the browser on reload.
function watchLoad () {
  const frames = window.ordinaryLoad = { connecting: 0, early: 0, ready: 0 }
  function frame () {
    const stop = document.querySelector('[data-tid="header-stop"]')
    const visible = stop && stop.getClientRects().length && getComputedStyle(stop).visibility === 'visible'
    if (document.querySelector('[data-tid="connection-connecting"]')) frames.connecting++
    if (document.querySelector('[data-tid="overview-page"]')) frames.ready++
    else if (visible) frames.early++
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}

for (const width of [320, 390, 1280]) {
  for (const host of ['LAN', 'hosted']) {
    test(`no stop in any frame before Overview on an ordinary ${host} load and reload at ${width}px`, async ({ page, isMobile }) => {
      test.skip(isMobile !== (width < 600), 'Match the device to the viewport')
      await page.setViewportSize({ width, height: 844 })
      const lan = 'http://192.168.1.37'
      const hold = host === 'LAN' ? (await servedByNewPrinter(page, mallow(true), lan)).hold : await hostedMallow(page, true)
      await page.addInitScript(watchLoad)
      for (const reload of [false, true]) {
        const open = hold()
        if (reload) await page.reload({ waitUntil: 'domcontentloaded' })
        else await page.goto((host === 'LAN' ? lan : WEB) + '/mallow-8a7f', { waitUntil: 'domcontentloaded' })
        await expect(page.getByTestId('connection-try-again')).toBeAttached({ timeout: 30_000 })
        await expect.poll(() => page.evaluate(() => window.ordinaryLoad.connecting)).toBeGreaterThan(1)
        open()
        await ready(page)
        await expect(page.getByTestId('overview-page')).toBeVisible()
        await expect(headerStop(page)).toBeVisible()
        await expect.poll(() => page.evaluate(() => window.ordinaryLoad.ready)).toBeGreaterThan(0)
        expect(await page.evaluate(() => window.ordinaryLoad.early), reload ? 'reload' : 'load').toBe(0)
      }
    })

    test(`no stop in any frame of an ordinary ${host} printer switch at ${width}px`, async ({ page, isMobile }) => {
      test.skip(isMobile !== (width < 600), 'Match the device to the viewport')
      await page.setViewportSize({ width, height: 844 })
      // The browser's own question was answered long ago: while it is open, the page explains it and the stop stands.
      await page.addInitScript(() => {
        const query = navigator.permissions.query.bind(navigator.permissions)
        navigator.permissions.query = async what => /^local-network/.test(what.name) ? { state: 'granted' } as PermissionStatus : query(what)
      })
      const lan = 'http://192.168.1.37'
      const apiUrl = 'https://bcdefghijklmnopqrstu.muonlan.net'
      const other = host === 'LAN' ? await savedOak(page, mallow(true)) : await oakAnswersAt(page, mallow(true), apiUrl)
      if (host === 'LAN') await servedByNewPrinter(page, mallow(true), lan)
      else await hostedMallow(page, true, { ...oak, apiUrl, socketUrl: apiUrl.replace(/^http/, 'ws') + '/websocket' })
      await page.goto((host === 'LAN' ? lan : WEB) + '/mallow-8a7f')
      await ready(page)
      await expect(page.getByTestId('overview-page')).toBeVisible()
      await expect(headerStop(page)).toBeVisible()
      const open = other.hold()
      await page.evaluate(watchLoad)
      await page.evaluate(async path => {
        const { default: router } = await import(/* @vite-ignore */ ['', 'src', 'router', 'index.ts'].join('/'))
        await router.push(path)
      }, oakPath)
      await expect.poll(() => page.evaluate(() => window.ordinaryLoad.connecting)).toBeGreaterThan(1)
      open()
      await expect(page.getByTestId('overview-page')).toBeVisible()
      await expect(headerStop(page)).toBeVisible()
      expect(await page.evaluate(() => window.ordinaryLoad.early)).toBe(0)
    })
  }
}

test('an active question outside main brings the stop before the next frame', async ({ page }) => {
  const { hold } = await servedByNewPrinter(page, mallow(true))
  const open = hold()
  await page.goto(HOTSPOT)
  await ready(page)
  await expect(page.getByTestId('connection-try-again')).toBeVisible()
  await expect(page.getByTestId('header-stop')).toBeHidden()
  const visible = await page.evaluate(async () => {
    const app = (document.querySelector('.v-application') as any).__vue__
    app.$confirm('Continue?', { title: 'A question' })
    await new Promise(resolve => requestAnimationFrame(resolve))
    const stop = document.querySelector('[data-tid="header-stop"]')!
    return !!document.querySelector('.v-dialog__content--active') && getComputedStyle(stop).visibility === 'visible'
  })
  expect(visible).toBe(true)
  open()
})

test('Network, opened from the rail while the page connects, brings the stop; a hint does not', async ({ page, isMobile }) => {
  test.skip(isMobile, 'The rail is the desktop\'s')
  const { hold } = await servedByNewPrinter(page, mallow(true))
  const open = hold()
  await page.goto(HOTSPOT)
  await ready(page)
  await expect(page.getByTestId('connection-try-again')).toBeVisible()
  await expect(page.getByTestId('header-stop')).toBeHidden()
  await page.evaluate(() => {
    const hint = document.createElement('div')
    hint.className = 'v-tooltip__content menuable__content__active'
    document.querySelector('.v-application')!.append(hint)
  })
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await expect(page.getByTestId('header-stop')).toBeHidden()
  await page.getByTestId('rail-route').click()
  await expect(page.getByTestId('network-quick')).toBeVisible()
  await expect(headerStop(page)).toBeVisible({ timeout: 500 })
  open()
})

for (const why of ['help', 'reason', 'offline', 'refusal', 'unreachable', 'approval'] as const) {
  test(`the stop appears with ${why} during the first connection`, async ({ page }) => {
    const { hold } = await servedByNewPrinter(page, mallow(true))
    const open = hold()
    await page.goto(HOTSPOT)
    await ready(page)
    await expect(page.getByTestId('connection-try-again')).toBeVisible()
    await expect(page.getByTestId('header-stop')).toBeHidden()
    const tid = await page.evaluate(async ({ why, id }) => {
      switch (why) {
        case 'reason': {
          const { printerPagesState } = await import(/* @vite-ignore */ ['', 'src', 'services', 'printer-pages', 'index.ts'].join('/'))
          printerPagesState.reason = 'The address changed.'
          return 'connection-reason'
        }
        case 'offline':
          window.dispatchEvent(new Event('offline'))
          return 'connection-offline'
        case 'refusal': {
          const { localSession } = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'local-session.ts'].join('/'))
          const { default: store } = await import(/* @vite-ignore */ ['', 'src', 'store', 'index.ts'].join('/'))
          localSession.refused = { apiUrl: store.state.config.apiUrl, printerId: id }
          return 'access-status'
        }
        case 'unreachable': {
          const { default: store } = await import(/* @vite-ignore */ ['', 'src', 'store', 'index.ts'].join('/'))
          await store.dispatch('socket/onSocketConnecting', false)
          return 'connection-unreachable'
        }
        case 'approval': {
          const { activationState } = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'activate.ts'].join('/'))
          activationState.approval = { pending: Promise.resolve('123456'), outcome: new Promise(() => {}), cancel () {} }
          return 'approval-cancel'
        }
        case 'help': return 'connection-help'
      }
    }, { why, id: MALLOW_ID })
    await expect(page.getByTestId(tid)).toBeVisible({ timeout: 10_000 })
    await expect(headerStop(page)).toBeVisible({ timeout: 500 })
    open()
  })
}

test('the first failed try shows the stop with No answer yet', async ({ page }) => {
  const { hold } = await servedByNewPrinter(page, mallow(true))
  const open = hold()
  await page.goto(HOTSPOT)
  await ready(page)
  await expect(page.getByTestId('connection-try-again')).toBeVisible()
  await expect(page.getByTestId('header-stop')).toBeHidden()
  await page.evaluate(() => {
    const app = (document.querySelector('.v-application') as any).__vue__
    app.$socket.connection.dispatchEvent(new CloseEvent('close', { code: 1006 }))
  })
  await expect(page.getByText('No answer yet.', { exact: false })).toBeVisible({ timeout: 1500 })
  await expect(headerStop(page)).toBeVisible({ timeout: 500 })
  open()
  await expect(page.getByTestId('overview-page')).toBeVisible()
})

function holdOpening (page: Page, bluetooth = false) {
  // Pause only the opening identity read. The shortcut's independent requests still get real replies.
  return page.evaluateHandle(async ({ oak, path, bluetooth }) => {
    const { default: router } = await import(/* @vite-ignore */ ['', 'src', 'router', 'index.ts'].join('/'))
    const { onStopPressed } = await import(/* @vite-ignore */ ['', 'src', 'services', 'print-start', 'interrupt.ts'].join('/'))
    if (window.loadingTrace) onStopPressed(() => { window.loadingTrace.pressed++ })
    if (bluetooth) {
      const { bluetoothWay } = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'bluetooth-way.ts'].join('/'))
      Object.assign(bluetoothWay, { phase: 'connecting', key: oak.endpointId })
    }
    let resume!: () => void
    const held = new Promise<void>(resolve => { resume = resolve })
    const original = window.fetch
    window.fetch = async (url, init) => {
      if (url !== oak.apiUrl + '/server/muon/identity') return original(url, init)
      window.fetch = original
      const response = await original(url, { ...init, signal: null })
      await held
      return response
    }
    await router.push(path)
    return resume
  }, { oak, path: oakPath, bluetooth })
}

for (const why of ['Bluetooth', 'Connect anyway', 'stop advice']) {
  test(`the stop appears with ${why} while opening a different printer`, async ({ page }) => {
    const { printer } = await servedByNewPrinter(page, mallow(true))
    await savedOak(page, printer)
    await page.goto(HOTSPOT)
    await ready(page)
    await expect(headerStop(page)).toBeVisible()
    const release = await holdOpening(page)
    await expect(page.getByTestId('printer-opening')).toBeVisible()
    await expect(page.getByTestId('header-stop')).toBeHidden()
    if (why === 'Connect anyway') {
      await page.evaluate(async oak => {
        const { printerPagesState } = await import(/* @vite-ignore */ ['', 'src', 'services', 'printer-pages', 'index.ts'].join('/'))
        printerPagesState.notOpened = {
          slug: location.pathname.slice(1),
          trying: true,
          line: 'Opening…',
          ask: false,
          action: 'Connect anyway',
          plain: { id: oak.endpointId, label: oak.name, hosts: [], reach: 'yes', said: null, looking: true, gaveUp: false }
        }
      }, oak)
      await expect(page.getByTestId('printer-opening-anyway')).toBeVisible()
    } else if (why === 'stop advice') {
      await page.evaluate(async () => {
        const { stopRoutes } = await import(/* @vite-ignore */ ['', 'src', 'services', 'control', 'stop-ways.ts'].join('/'))
        stopRoutes.noWay = () => true
      })
      await expect(page.getByTestId('stop-no-way')).toBeVisible({ timeout: 2500 })
    } else {
      await expect(page.getByTestId('printer-opening-long')).toBeVisible({ timeout: 7000 })
    }
    await expect(headerStop(page)).toBeVisible({ timeout: 500 })
    await release.evaluate(resume => resume())
  })
}

// The real button's box just before switching printers.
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
    if (!bar || !location.pathname.startsWith('/oak-')) return
    trace.started ??= performance.now()
    const stop = bar.querySelector('[data-tid="header-stop"]')
    if (!stop) return fail('missing button')
    const box = stop.getBoundingClientRect()
    if (Math.abs(box.x - slot.x) > 1 || Math.abs(box.y - slot.y) > 1 || Math.abs(box.width - slot.width) > 1) fail('stop moved')
    if (box.left < 0 || box.right > innerWidth) fail('stop outside viewport')
    const visible = getComputedStyle(stop).visibility === 'visible'
    if (visible) {
      trace.shown ??= performance.now()
      trace.visible++
    } else {
      if (trace.visible) fail('stop disappeared')
      if (!stop.matches('[inert][aria-hidden="true"][tabindex="-1"]')) fail('hidden stop accessible')
      trace.hidden++
    }
    const bell = bar.querySelector('[data-tid="notices-bell"]')?.getBoundingClientRect()
    const account = bar.querySelector('[data-tid="account"]')?.getBoundingClientRect()
    if (bell && account && bell.left < account.right && account.left < bell.right) fail('bell overlaps account')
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
  for (const why of ['connected', 'timeout', 'shortcut', '200% text', 'dialog']) {
    test(`empty stop space at ${width}px until ${why}`, async ({ page, isMobile, account }) => {
      test.skip(isMobile !== (width < 600), 'Match the device to the viewport')
      await page.setViewportSize({ width, height: 844 })
      const { printer } = await servedByNewPrinter(page, mallow(true))
      await savedOak(page, printer)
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
      await expect(page.getByTestId('connection-connecting')).toHaveCount(0)
      await expect(page.getByTestId('notices-bell')).toBeVisible()
      await page.evaluate(() => document.fonts.ready.then(() => {}))
      const slot = (await stop.boundingBox())!
      if (why === '200% text' && !isMobile) expect(slot.width).toBeGreaterThan(186)
      if (why === 'timeout' || why === '200% text') {
        await page.evaluate(async account => {
          const { cloudState } = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'state.ts'].join('/'))
          cloudState.account = account
        }, account.account)
        await expect(page.getByTestId('notices-bell')).toBeVisible()
        if (!isMobile) await expect(page.getByTestId('account')).toBeVisible()
      } else if (!isMobile) await expect(page.getByTestId('topbar-more')).toBeVisible()
      await page.evaluate(watchHeader, slot)
      const release = await holdOpening(page, why === 'timeout')
      const opening = page.getByTestId('printer-opening')
      await expect(opening).toBeVisible()
      await expect(stop).toBeHidden()
      if (why === 'timeout') await expect(page.getByTestId('printer-opening-bluetooth')).toBeVisible()
      if (why === '200% text') {
        await expect(page.getByTestId('printer-switch')).toContainText(oak.name)
        expect(await page.locator('.printer-switch__name').evaluate(el => getComputedStyle(el).fontSize)).toBe('30px')
        await expect(page.getByTestId('notices-bell')).toBeVisible()
        if (isMobile) {
          await expect(page.locator('.app-header').getByTestId('account')).toHaveCount(0)
          await expect(page.getByTestId('quick-actions')).toBeVisible()
        } else await expect(page.getByTestId('account')).toBeVisible()
      }
      const stops = () => printer.asked.filter(a => a.path === '/printer/emergency_stop')
      const press = () => isMobile
        ? page.touchscreen.tap(slot.x + slot.width / 2, slot.y + slot.height / 2)
        : page.mouse.click(slot.x + slot.width / 2, slot.y + slot.height / 2)
      await press()
      await expect(page.locator('.menuable__content__active, .v-dialog--active')).toHaveCount(0)
      expect(stops()).toHaveLength(0)
      const dialog = page.locator('.v-dialog--active')
      if (why === 'dialog') {
        await page.evaluate(() => {
          const app = (document.querySelector('.v-application') as any).__vue__
          app.$confirm('Continue?', { title: 'A question' })
        })
        await expect(dialog).toBeVisible()
        await expect(stop).toBeVisible({ timeout: 500 })
        await expect.poll(() => page.evaluate(() => window.loadingTrace.dialogTop)).toBeGreaterThan(0)
        expect(stops()).toHaveLength(0)
      }

      const finger = isMobile && why === '200% text' ? await page.context().newCDPSession(page) : null
      if (finger) {
        await finger.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: slot.x + slot.width / 2, y: slot.y + slot.height / 2 }] })
        await expect(stop).toBeHidden()
      }
      if (why === 'connected' || why === '200% text') await release.evaluate(resume => resume())
      if (why === 'shortcut') {
        await page.evaluate(async () => {
          const { stopRoutes } = await import(/* @vite-ignore */ ['', 'src', 'services', 'control', 'stop-ways.ts'].join('/'))
          const trace = window.loadingTrace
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
        if (finger) {
          await finger.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
          await finger.detach()
        }
        await expect(opening).toHaveCount(0)
        await expect(page.getByTestId('connection-connecting')).toHaveCount(0)
        await expect(page.getByTestId('notices-bell')).toBeVisible()
        if (why === '200% text' && !isMobile) await expect(page.getByTestId('account')).toBeVisible()
      } else await expect(opening).toBeVisible()
      if (why === 'timeout') {
        const elapsed = await page.evaluate(() => window.loadingTrace.shown! - window.loadingTrace.started!)
        expect(elapsed).toBeGreaterThan(19_000)
        expect(elapsed).toBeLessThan(21_000)
        await expect(page.getByTestId('notices-bell')).toBeVisible()
        if (!isMobile) await expect(page.getByTestId('account')).toBeVisible()
      }
      if (why === 'dialog') await expect(dialog).toBeVisible()
      if (why !== 'shortcut') expect(stops()).toHaveLength(0)
      if (why === 'timeout') {
        await page.evaluate(async () => {
          const { default: router } = await import(/* @vite-ignore */ ['', 'src', 'router', 'index.ts'].join('/'))
          const { printerPagesState } = await import(/* @vite-ignore */ ['', 'src', 'services', 'printer-pages', 'index.ts'].join('/'))
          const alias = 'oak-renamed-1a2b'
          printerPagesState.aliases = { ...printerPagesState.aliases, [alias]: router.currentRoute.params.printer }
          await router.replace('/' + alias)
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        })
        await expect(opening).toBeVisible()
        await expect(stop).toBeVisible({ timeout: 1000 })
      }
      const trace = await page.evaluate(() => window.loadingTrace)
      expect(trace.pressed).toBe(why === 'shortcut' ? 1 : 0)
      expect(trace.hidden).toBeGreaterThan(0)
      if (why === 'dialog') expect(trace.dialogTop).toBeGreaterThan(0)
      expect(trace.faults).toEqual([])
      if (why === 'timeout' || why === 'shortcut' || why === 'dialog') await release.evaluate(resume => resume())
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

test('the HTTPS login names the stop target with two saved printers', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 844 })
  await hostedMallow(page, true, true)
  await page.goto(WEB + '/mallow-8a7f')
  await ready(page)
  await expect(page.getByTestId('overview-page')).toBeVisible()
  // From here on the printer asks for a sign-in. One that needs none lets the person straight back in.
  await page.route(`https://${PRINTER.secure}/access/**`, route => route.fulfill({ status: 401, json: {}, headers: { 'access-control-allow-origin': '*' } }))
  // An opening that is still under way can sign in after the first sign-out.
  await expect(async () => {
    await page.evaluate(async () => {
      const { default: store } = await import(/* @vite-ignore */ ['', 'src', 'store', 'index.ts'].join('/'))
      await store.dispatch('auth/logout')
    })
    await expect(page.locator('.login-card input[type=password]')).toBeVisible({ timeout: 2000 })
  }).toPass({ timeout: 15_000 })
  const target = page.locator('.app-header__target')
  await expect(target).toContainText('Mallow')
  await expect(target).toBeInViewport({ ratio: 1 })
  await expect(headerStop(page)).toHaveAccessibleName(/Mallow/)
  await expect(headerStop(page)).toBeInViewport({ ratio: 1 })
})

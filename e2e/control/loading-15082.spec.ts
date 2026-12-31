import { expect, ready, test } from '../fixtures'
import { HOTSPOT, NewPrinter, SETUP, printerAnswersAt, servedByNewPrinter } from './new-printer-fake'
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
    const { printer } = await servedByNewPrinter(page, mallow(true))
    const lan = 'http://192.168.1.37'
    await printerAnswersAt(page, lan, printer, { via: 'lan', serves: false })
    await page.goto(HOTSPOT)
    await ready(page)
    await expect(page).toHaveURL(`${HOTSPOT}/mallow-8a7f`)
    await expect.poll(() => page.evaluate(async () => {
      const { default: store } = await import(/* @vite-ignore */ ['', 'src', 'store', 'index.ts'].join('/'))
      return store.state.printer.printer.print_stats?.state
    })).toBe('printing')
    const stop = headerStop(page)
    await expect(stop).toBeVisible()
    // Replay the socket and address changes separately on a drop, together on an upgrade.
    const change = (address: string | null) => page.evaluate(async address => {
      const { default: store } = await import(/* @vite-ignore */ ['', 'src', 'store', 'index.ts'].join('/'))
      const { printerPagesState } = await import(/* @vite-ignore */ ['', 'src', 'services', 'printer-pages', 'index.ts'].join('/'))
      store.commit('socket/setSocketOpen', false)
      store.commit('socket/setSocketConnecting', true)
      if (address) {
        // The same printer found on the LAN while its page was open on the hotspot.
        printerPagesState.learned[address] = 'mallow-8a7f'
        store.commit('config/setInitApiConfig', { apiUrl: address, socketUrl: address.replace(/^http/, 'ws') + '/websocket' })
      }
    }, address)
    if (dropped) {
      await change(null)
      await expect(page.getByTestId('connection-reconnecting')).toBeVisible()
      await expect(stop).toBeVisible()
    }
    await change(lan)
    await expect(page.getByTestId('connection-connecting')).toBeVisible()
    const stops = () => printer.asked.filter(a => a.path === '/printer/emergency_stop').length
    const before = stops()
    await stop.click({ timeout: 3000 })
    await expect.poll(stops).toBeGreaterThan(before)
    await expect(page.getByTestId('stop-notice')).toBeVisible()
  })
}

for (const finished of [true, false]) {
  test(`KAN-15082: the header while connecting from ${finished ? 'a completed set-up' : 'Open printer page'}`, async ({ page }) => {
    await servedByNewPrinter(page, mallow(finished))
    // Let the printer answer the initial HTTP reads, then hold the page's first socket open event.
    await page.addInitScript(() => {
      if (location.pathname === '/setup') return
      const Socket = window.WebSocket
      window.WebSocket = class extends Socket {
        constructor (...args: ConstructorParameters<typeof Socket>) {
          super(...args)
          if (new URL(this.url).pathname === '/websocket') this.addEventListener('open', event => event.stopImmediatePropagation())
        }
      }
    })
    await page.goto(`${HOTSPOT}/setup`)
    if (!finished) await page.getByTestId('setup-moving-open').click()
    await expect(page).toHaveURL(`${HOTSPOT}/mallow-8a7f`, { timeout: 30_000 })
    await ready(page)
    await expect(page.getByTestId('connection-connecting')).toBeVisible()
    await headerStop(page).click({ trial: true, timeout: 3000 })
    await page.reload()
    await ready(page)
    await expect(page.getByTestId('connection-connecting')).toBeVisible()
    await expect(headerStop(page)).toHaveCount(0)
  })
}

import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'
import VueRouter from 'vue-router'
import * as steps from '@/components/muon-setup/load-walk'
import BluetoothSetupDialog from '../BluetoothSetupDialog.vue'
import type { BleSetupResult } from '@/services/muon-ble/setup'
import type { NearbyPrinter } from '@/services/muon-ble/nearby'
import { resetSetupState, setLocal, setupState } from '@/services/muon-setup/state'
import { NewPrinter, SETUP } from '@/services/muon-setup/__tests__/new-printer'
import messages from '@/locales/setup-parts/english'
import { dismissStop, stopState } from '@/services/control/emergency-stop'
import { setupStopForKey } from '@/services/muon-setup/stop-key'

Vue.use(VueRouter)

/** Set-up over Bluetooth, from the first word to the last, with a printer that keeps the real one's rules. */
const MALLOW: NearbyPrinter = { deviceId: 'dev', device: {} as NearbyPrinter['device'], localName: 'muon-m1-mal8a7f', display: 'M1 · 8a7f', endpointId: null, advert: null, heardAt: 1 }

const said = (key: string, values: Record<string, unknown> = {}): string => {
  const text = key.split('.').reduce((node: any, part) => node?.[part], messages)
  return typeof text === 'string' ? text.replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? '')) : key
}

const Btn = { inheritAttrs: false, render (this: any, h: any) { return h('button', { attrs: this.$attrs, on: this.$listeners }, this.$slots.default) } }

function open (printer: NewPrinter, props: Record<string, unknown> = {}, page = '/') {
  const transport = {
    async fetch (path: string, init?: RequestInit) {
      const url = new URL(path, 'http://printer.invalid')
      const { status, body } = printer.ask({ who: 'laptop', via: 'bluetooth', method: init?.method ?? 'GET', path: url.pathname, args: { ...Object.fromEntries(url.searchParams), ...(init?.body ? JSON.parse(String(init.body)) : {}) } })
      return new Response(JSON.stringify(status === 200 ? { result: body } : body), { status })
    }
  }
  const close = vi.fn(async () => {})
  const connector = async (): Promise<BleSetupResult> => ({
    ok: true,
    session: { printerId: printer.printerId, pageId: printer.clientId, code: 'F6QTDH', transport, state: printer.ask({ via: 'bluetooth', method: 'GET', path: SETUP }).body, close, closed: new Promise(() => {}) }
  })
  const router = new VueRouter({ mode: 'abstract', routes: [{ path: '/' }, { path: '/:printer' }] })
  router.push(page).catch(() => {})
  const wrapper = mount(BluetoothSetupDialog, {
    propsData: { value: true, printer: MALLOW, connector, ...props },
    stubs: { VDialog: { template: '<div><slot /></div>' }, SetupStage: true, AppBtn: Btn, VBtn: Btn, VIcon: true, VTextField: true, VProgressCircular: true, VProgressLinear: true, StopOctagon: true, FrameIcon: true },
    mocks: { $t: said },
    router
  })
  const tid = (id: string) => wrapper.find(`[data-tid="${id}"]`)
  const settle = async (ms = 0) => { await vi.dynamicImportSettled(); await vi.advanceTimersByTimeAsync(ms); await wrapper.vm.$nextTick() }
  return { wrapper, tid, settle, close }
}

async function accept (tid: ReturnType<typeof open>['tid']) {
  await vi.advanceTimersByTimeAsync(600)
  const button = tid('ble-sas-match')
  expect(button.attributes('disabled')).toBeUndefined()
  await button.trigger('pointerdown')
  button.element.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('requestAnimationFrame', (draw: FrameRequestCallback) => setTimeout(draw, 16))
  resetSetupState()
  setLocal({ droveSetup: false, changingWifi: false, joinRev: null, claimed: false, tokens: {} })
})
afterEach(() => { dismissStop(); vi.unstubAllGlobals(); vi.useRealTimers() })

describe('a chosen printer over Bluetooth', () => {
  it('holds the Bluetooth claim and comparison until the steps arrive', async () => {
    const load = steps.loadWalk
    let resume!: () => void
    const delay = new Promise<void>(resolve => { resume = resolve })
    const slow = vi.spyOn(steps, 'loadWalk').mockImplementation(() => delay.then(load))
    const printer = new NewPrinter()
    const { wrapper, tid, settle } = open(printer)
    try {
      await settle()
      expect(tid('ble-sas-getting').exists()).toBe(true)
      expect(printer.posts).toEqual([])
      resume()
      await settle()
      await settle()
      expect(printer.posts.filter(path => path === 'driver')).toHaveLength(1)
      expect(tid('ble-sas').exists()).toBe(true)
    } finally {
      wrapper.destroy()
      slow.mockRestore()
    }
  })

  it('another full id at the other end gets nothing: no claim, and the page is told', async () => {
    const printer = new NewPrinter()
    const { wrapper, tid, settle, close } = open(printer, { wanted: 'ef'.repeat(32) })
    await settle()
    await settle()
    expect(printer.posts).toEqual([])
    expect(tid('ble-sas').exists()).toBe(false)
    expect(close).toHaveBeenCalled()
    expect(wrapper.emitted('another')).toHaveLength(1)
    wrapper.destroy()
  })

  it('the right id, also a copied one, gets no Wi-Fi password without the comparison', async () => {
    const printer = new NewPrinter()
    const { wrapper, tid, settle } = open(printer, { wanted: printer.printerId })
    await settle()
    await settle()
    expect(tid('ble-sas').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('Choose your Wi-Fi')
    expect(printer.posts).not.toContain('network')
    wrapper.destroy()
  })
})

describe('a new printer over Bluetooth', () => {
  it('waits for the final drawing and another half second, then requires a press begun on Match', async () => {
    let finish!: () => void
    const finished = new Promise<void>(resolve => { finish = resolve })
    Object.defineProperty(Element.prototype, 'getAnimations', { configurable: true, value: () => [{ finished }] })
    const printer = new NewPrinter()
    const { wrapper, tid, settle } = open(printer)
    try {
      await settle(3000)
      const button = tid('ble-sas-match')
      expect(button.attributes('disabled')).toBeDefined()
      finish()
      await settle(499)
      expect(button.attributes('disabled')).toBeDefined()
      button.element.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
      await settle(100)
      expect(button.attributes('disabled')).toBeUndefined()
      button.element.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
      await button.trigger('click')
      expect(printer.posts).not.toContain('driver/live')
      await accept(tid)
      await settle()
      expect(printer.posts).toContain('driver/live')
    } finally {
      Reflect.deleteProperty(Element.prototype, 'getAnimations')
      wrapper.destroy()
    }
  })

  it.each([false, true])('dismisses before release (matched %s)', async matched => {
    const printer = new NewPrinter()
    const { wrapper, tid, settle, close } = open(printer)
    await settle()
    await settle()
    if (matched) await accept(tid)
    await settle()
    const released = vi.fn()
    wrapper.vm.$on('input', () => released(printer.doc.driver, close.mock.calls.length))
    await tid('ble-setup-close').trigger('click')
    expect(released).toHaveBeenCalledWith(expect.any(Object), 0)
    await wrapper.setProps({ value: false })
    await settle()
    expect(printer.posts).toContain('driver/release')
    expect(close).toHaveBeenCalledOnce()
    wrapper.destroy()
  })

  it('dismisses even when a claim has not returned', async () => {
    const { wrapper, tid, settle } = open(new NewPrinter())
    await settle()
    vi.spyOn(wrapper.vm.client!, 'claimDriver').mockReturnValueOnce(new Promise(() => {}))
    wrapper.vm.compare()
    await tid('ble-setup-close').trigger('click')
    expect(wrapper.emitted('input')).toEqual([[false]])
    wrapper.destroy()
  })

  it('requires a full view of each row once before enabling Match', async () => {
    const observe = vi.fn()
    const disconnect = vi.fn()
    let report!: (target: Element, intersectionRatio: number) => void
    vi.stubGlobal('IntersectionObserver', class {
      observe = observe
      disconnect = disconnect
      constructor (notify: IntersectionObserverCallback) {
        report = (target, intersectionRatio) => notify([{ target, intersectionRatio } as IntersectionObserverEntry], this as unknown as IntersectionObserver)
      }
    })
    const { wrapper, tid, settle } = open(new NewPrinter())
    await settle(1000)
    const [first, last] = Array.from(tid('ble-sas').element.children)
    expect(observe.mock.calls).toEqual([[first], [last]])
    report(first, 1)
    report(last, 0.99)
    await settle(600)
    expect(tid('ble-sas-match').attributes('disabled')).toBeDefined()
    report(first, 0)
    report(last, 1)
    await settle(600)
    expect(disconnect).toHaveBeenCalledOnce()
    expect(tid('ble-sas-match').attributes('disabled')).toBeUndefined()
    wrapper.destroy()
  })

  it.each([true, false])('explains the wait and accepts focus on or inside the group (early %s)', async early => {
    const disconnect = vi.fn()
    vi.stubGlobal('IntersectionObserver', class {
      observe = vi.fn()
      disconnect = disconnect
    })
    const { wrapper, tid, settle } = open(new NewPrinter())
    await settle(early ? 0 : 1000)
    const button = tid('ble-sas-match')
    const group = tid('ble-sas')
    expect(group.attributes('tabindex')).toBe('0')
    expect(button.attributes('aria-describedby')).toBe('ble-sas-hint')
    expect(wrapper.get('#ble-sas-hint').text()).toContain('focus the character group')
    await (early ? group : group.get('span')).trigger('focusin')
    await settle(499)
    expect(button.attributes('disabled')).toBeDefined()
    await settle(100)
    expect(button.attributes('disabled')).toBeUndefined()
    expect(button.attributes('aria-describedby')).toBeUndefined()
    expect(disconnect).toHaveBeenCalledOnce()
    wrapper.destroy()
  })

  it('keeps the code on the drawing when the slow hint arrives', async () => {
    const { wrapper, settle, tid } = open(new NewPrinter())
    await settle()
    await settle(16000)
    expect(tid('setup-ble-compare').text()).toContain('Turn the knob a little')
    expect(wrapper.findComponent({ name: 'SetupFrame' }).props('view')).toBe('code')
    expect(tid('ble-sas-match').exists()).toBe(true)
    wrapper.destroy()
  })

  it('asks whether its screen shows the characters that are really there, and has set nothing until the yes', async () => {
    const printer = new NewPrinter()
    const { wrapper, tid, settle } = open(printer)
    await settle()
    await settle()
    expect(printer.onScreen).toMatch(/^.{8}$/)
    expect(tid('ble-sas').findAll('div[aria-hidden]').wrappers.map(row => row.text())).toEqual([printer.onScreen!.slice(0, 4), printer.onScreen!.slice(4)])
    expect(printer.posts).toEqual(['driver', 'driver/compare', 'driver/compare'])
    expect(printer.doc.state).toBe('new')
    await accept(tid)
    await settle()
    // The Wi-Fi networks, with no Start to press again.
    expect(wrapper.text()).toContain('Choose your Wi-Fi')
    wrapper.destroy()
  })

  it('files the claim token only after the yes; a new connection waits with the words for it, and goes on', async () => {
    const printer = new NewPrinter()
    const { wrapper, tid, settle } = open(printer)
    const filed = () => Object.keys(setupState.local.tokens)
    await settle()
    await settle()
    expect(filed()).toEqual([])
    await accept(tid)
    await settle()
    expect(filed()).toEqual([`link:${printer.printerId}`])

    const ask = vi.spyOn(printer, 'ask')
    await (wrapper.vm as any).connect()
    await settle()
    await settle()
    const claims = ask.mock.calls.map(call => call[0]).filter(request => request.path === `${SETUP}/driver`)
    expect(claims.length).toBeGreaterThan(0)
    expect(claims.filter(request => request.args?.driver_token)).toEqual([])
    expect(wrapper.text()).toContain('It’s free again in about a minute')
    printer.wait(31)
    await settle(2000)
    await settle()
    expect(tid('ble-sas').exists()).toBe(true)
    await (wrapper.vm as any).theyDiffer()
    expect(filed()).toEqual([])
    wrapper.destroy()
  })

  it('goes all the way: joined, named, finished, and then the first press of the knob', async () => {
    const printer = new NewPrinter()
    const { wrapper, tid, settle } = open(printer)
    await settle()
    await settle()
    await accept(tid)
    await settle()
    const steps = wrapper.findComponent({ name: 'SetupWifiSteps' }).vm as any
    steps.password = 'correct horse battery'
    steps.selected = 'HomeWiFi'
    await steps.join(steps.networks[0])
    printer.operationOver()
    await settle(2000)
    expect(wrapper.text()).toContain('Mallow is online')
    expect(wrapper.text()).toContain('It is on HomeWiFi now.')
    await tid('region-pick').setValue('GB')
    await tid('region-confirm').trigger('click')
    await settle()
    printer.operationOver()
    await settle(2000)
    if (tid('join-continue').exists()) await tid('join-continue').trigger('click')
    await settle()
    await steps.saveName()
    await steps.chooseRemote('later')
    await settle()
    expect(wrapper.text()).toContain('First calibration')
    await tid('ready-later').trigger('click')
    await settle()
    await settle()
    expect(printer.doc.state).toBe('complete')
    expect(printer.posts.filter(p => p === 'finish')).toHaveLength(1)
    expect(tid('setup-press').text()).toContain('Press Mallow’s knob once')
    // Bluetooth ends with the set-up: the person says that it was pressed.
    await tid('setup-press-done').trigger('click')
    await settle()
    expect(wrapper.emitted('finished')).toHaveLength(1)
    wrapper.destroy()
  })

  it('a dark screen: goes to the printer\'s own Wi-Fi by its four characters, and leaves the printer free for it', async () => {
    const printer = new NewPrinter()
    const { wrapper, tid, settle, close } = open(printer)
    await settle()
    await settle()
    await tid('ble-sas-dark').trigger('click')
    await settle()
    // Nobody has compared the characters: the network is not called by the name the device gives.
    expect(tid('ble-sas-match').exists()).toBe(false)
    expect(tid('setup-own-wifi').findAll('li')).toHaveLength(3)
    expect(tid('setup-own-wifi-name').text()).toContain(said('app.muon.setup.own_wifi.password'))
    expect(tid('setup-own-wifi-name').text()).toContain('starts with Muon- and ends with 8a7f')
    expect(tid('setup-own-wifi-name').text()).not.toMatch(/mallow/i)
    expect(tid('setup-own-wifi-open').attributes('href')).toBe('http://10.42.0.1/setup')
    expect(close).toHaveBeenCalled()
    // The same laptop, now on that Wi-Fi: another device to the printer, and it is not asked about.
    expect(printer.ask({ who: 'on its Wi-Fi', method: 'POST', path: `${SETUP}/driver`, args: { kind: 'phone', client_id: 'x', app_setup: 1 } }).body.ok).toBe(true)
    wrapper.destroy()
  })

  it('after "They\'re different" its Wi-Fi is told by the four characters too, whatever name it gave', async () => {
    const printer = new NewPrinter()
    const { wrapper, tid, settle } = open(printer)
    await settle()
    await settle()
    await (wrapper.vm as any).theyDiffer()
    await (wrapper.vm as any).useOtherWay()
    await settle()
    expect(setupState.state?.hotspot?.ssid).toBe('Muon-mallow-8a7f')
    expect(tid('setup-own-wifi-name').text()).toContain('Join the network that starts with Muon- and ends with 8a7f')
    expect(tid('setup-own-wifi-name').text()).not.toMatch(/mallow/i)
    wrapper.destroy()
  })

  it('a printer another device began to set up asks at its screen; the yes goes on by itself', async () => {
    const printer = new NewPrinter()
    printer.ask({ who: 'phone', method: 'POST', path: `${SETUP}/language`, args: { code: 'en', rev: 1 } })
    printer.wait(31)
    const { wrapper, tid, settle } = open(printer)
    await settle()
    await settle()
    expect(wrapper.text()).toContain(`Say yes on ${printer.doc.printer.name}`)
    expect(wrapper.text()).toMatch(/\d+ s left/)
    expect(tid('ble-gate-wifi').exists()).toBe(true)
    printer.answerAtScreen(true)
    await settle(3000)
    await settle()
    expect(tid('ble-sas').exists()).toBe(true)
    wrapper.destroy()
  })

  it('nobody answers at the printer: the wait ends, and says so', async () => {
    const printer = new NewPrinter()
    printer.ask({ who: 'phone', method: 'POST', path: `${SETUP}/language`, args: { code: 'en', rev: 1 } })
    printer.wait(31)
    const { wrapper, settle } = open(printer)
    await settle()
    await settle()
    printer.wait(61)
    await settle(3000)
    expect(setupState.gate?.kind).toBe('no_answer')
    expect(wrapper.text()).toContain('Nobody answered at Mallow')
    wrapper.destroy()
  })

  it('a printer without characters for this way: the way on is its own Wi-Fi, never a go-ahead without them', async () => {
    const printer = new NewPrinter()
    printer.doc.capabilities.compare_required = 1
    const ask = printer.ask.bind(printer)
    printer.ask = request => request.path === `${SETUP}/driver/compare`
      ? { status: 200, body: { ok: false, error: { code: 'compare_not_over_bluetooth', message: 'no' }, state: printer.state({ via: 'bluetooth' }) } }
      : ask(request)
    const { wrapper, tid, settle } = open(printer)
    await settle()
    await settle()
    expect(tid('setup-ble-no-code').text()).toContain(`${printer.doc.printer.name} can’t show characters here`)
    expect(tid('ble-code-again').exists()).toBe(false)
    expect(tid('ble-sas-match').exists()).toBe(false)
    wrapper.destroy()
  })

  it('a printer that says nothing at all is given up on, with what to do', async () => {
    const wrapper = mount(BluetoothSetupDialog, {
      propsData: { value: true, printer: MALLOW, connector: () => new Promise(() => {}) },
      stubs: { VDialog: { template: '<div><slot /></div>' }, SetupStage: true, AppBtn: Btn, VBtn: Btn, StopOctagon: true, VProgressCircular: true },
      mocks: { $t: said }
    })
    await vi.advanceTimersByTimeAsync(16000)
    expect(wrapper.text()).toContain('Still connecting')
    await vi.advanceTimersByTimeAsync(60000)
    expect(wrapper.find('[data-tid="setup-ble-failed"]').text()).toContain('Wait a minute')
    expect(wrapper.find('[data-tid="ble-use-wifi"]').exists()).toBe(true)
    wrapper.destroy()
  })

  it('sends the stop key over the link while the printer is still preparing', async () => {
    const fetch = vi.fn(async () => new Response('{"result":"ok"}'))
    const connector = vi.fn((_printer: unknown, options: { onTransport?: (t: object, id: string) => void }) => {
      options.onTransport?.({ fetch }, 'ab'.repeat(32))
      return new Promise<BleSetupResult>(() => {})
    })
    const wrapper = mount(BluetoothSetupDialog, {
      propsData: { value: true, printer: MALLOW, connector },
      stubs: { VDialog: { template: '<div><slot /></div>' }, SetupStage: true, AppBtn: Btn, VBtn: Btn, VIcon: true, VProgressCircular: true, StopOctagon: true },
      mocks: { $t: said }
    })
    await vi.advanceTimersByTimeAsync(10)
    expect(connector).toHaveBeenCalled()
    expect(wrapper.find('[data-tid="setup-estop"]').exists()).toBe(false)
    setupStopForKey()!.stop()
    await vi.advanceTimersByTimeAsync(100)
    expect(fetch).toHaveBeenCalledWith('/printer/emergency_stop', expect.objectContaining({ method: 'POST' }))
    wrapper.destroy()
  })

  it('shows no emergency stop in the sheet at any moment, and the stop key still sends at once', async () => {
    const printer = new NewPrinter()
    const { wrapper, tid, settle } = open(printer)
    const noStop = () => {
      expect(tid('setup-estop').exists()).toBe(false)
      expect(wrapper.text()).not.toContain('Emergency stop')
    }
    noStop()
    await settle()
    await settle()
    noStop()
    setupStopForKey()!.stop()
    await settle(7000)
    // Sent, as a person who presses stands beside a printer; not "Stopped" before the characters were compared.
    expect(printer.asked.some(a => a.path === '/printer/emergency_stop' && a.status === 200)).toBe(true)
    expect(stopState.phase).not.toBe('stopped')
    await accept(tid)
    await settle()
    noStop()
    setupStopForKey()!.stop()
    await settle()
    expect(stopState.phase).toBe('stopped')
    wrapper.destroy()
  })

  it.each([
    ['with another way on this network: draws the stop', { lan: { stopTarget: () => null, mayHaveStop: () => false } }, true],
    ['with no connection left: names the power instead', {}, false]
  ])('on a printer that turns out to be set up already, %s', async (_, props, drawn) => {
    const wrapper = mount(BluetoothSetupDialog, {
      propsData: { value: true, printer: MALLOW, connector: async (): Promise<BleSetupResult> => ({ ok: false, reason: 'set-up', message: '' }), ...props },
      stubs: { VDialog: { template: '<div><slot /></div>' }, SetupStage: true, AppBtn: Btn, VBtn: Btn, VIcon: true, VProgressCircular: true, StopOctagon: true, FrameIcon: true },
      mocks: { $t: said }
    })
    await vi.dynamicImportSettled()
    await vi.advanceTimersByTimeAsync(0)
    expect(wrapper.find('[data-tid="setup-estop"]').exists()).toBe(drawn)
    expect(wrapper.text().includes('switch it off at the power')).toBe(!drawn)
    wrapper.destroy()
  })

  // App.vue gives a window's stop the key over any page: App.stop-key-12607.spec.ts.
  it('holds the stop key over the page while it is open, and lets it go once closed', async () => {
    const printer = new NewPrinter()
    const { wrapper, settle } = open(printer)
    await settle()
    await settle()
    expect(setupStopForKey()?.overPage).toBe(true)
    await wrapper.setProps({ value: false })
    expect(setupStopForKey()).toBeUndefined()
    wrapper.destroy()
  })

  it('says for the whole calibration step that the printer may move, naming the key only while it has a way', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    const printer = new NewPrinter()
    const { wrapper, tid, settle } = open(printer)
    await settle()
    await settle()
    await accept(tid)
    await settle()
    expect(tid('setup-moving').exists()).toBe(false)
    // No item runs: loading filament shows none.
    setupState.state = { ...setupState.state!, cursor: 'ready', op: null }
    await settle()
    expect(tid('setup-moving').text()).toContain('The printer may move and heat up now.')
    expect(tid('setup-moving').text()).toContain('press Ctrl+Shift+E')
    expect(tid('setup-moving-open').exists()).toBe(false)
    expect(tid('setup-estop').exists()).toBe(false)
    const before = printer.asked.length
    setupStopForKey()!.stop()
    await settle(7000)
    expect(printer.asked.slice(before).some(a => a.path === '/printer/emergency_stop')).toBe(true)
    // The printer's own state has been read again since: back to the step, unanswered.
    setupState.state = { ...setupState.state!, cursor: 'ready', op: null }
    setupState.unreachable = true
    await settle()
    expect(tid('setup-moving').text()).not.toContain('Ctrl+Shift+E')
    expect(tid('setup-moving').text()).toContain('switch it off at the power')
    vi.unstubAllGlobals()
    wrapper.destroy()
  })

  it('takes no name and no "may move" from another printer\'s state', async () => {
    const boxwood = { state: 'in_progress', cursor: 'ready', op: null, driver: null, rev: 9, printer: { name: 'Boxwood', display: 'Boxwood · 367A' } } as never
    // Left by the set-up before this one.
    setupState.state = boxwood
    const { wrapper, tid, settle } = open(new NewPrinter())
    const name = () => wrapper.findComponent({ name: 'SetupStop' }).props('name')
    expect(name()).toBe('M1')
    await settle()
    await settle()
    expect(name()).toBe('Mallow')
    // News of the printer Control has open.
    setupState.state = boxwood
    await wrapper.vm.$nextTick()
    expect(name()).toBe('M1')
    expect(tid('setup-moving').exists()).toBe(false)
    wrapper.destroy()
  })

  it('over a printer\'s own page, whose printer has the key, the line names the screen and the power alone', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    const { wrapper, tid, settle } = open(new NewPrinter(), {}, '/boxwood-367a')
    await settle()
    await settle()
    await accept(tid)
    await settle()
    setupState.state = { ...setupState.state!, cursor: 'ready', op: null }
    await settle()
    expect(tid('setup-moving').text()).toMatch(/To stop it, use the stop on the printer's screen if it shows one, or switch it off at the power\.$/)
    vi.unstubAllGlobals()
    wrapper.destroy()
  })

  it('a word to the printer that it refuses is not an error of the page', async () => {
    const printer = new NewPrinter()
    const ask = printer.ask.bind(printer)
    printer.ask = request => request.path === `${SETUP}/driver/live` ? { status: 400, body: { error: { code: 400, message: 'no' } } } : ask(request)
    const refused = vi.fn()
    process.on('unhandledRejection', refused)
    const { wrapper, tid, settle } = open(printer)
    await settle()
    await settle()
    await accept(tid)
    await settle()
    vi.useRealTimers()
    await new Promise(resolve => setTimeout(resolve, 20))
    process.off('unhandledRejection', refused)
    expect(refused).not.toHaveBeenCalled()
    wrapper.destroy()
  })

  it('has the page form of the line name the key too', async () => {
    const printer = new NewPrinter()
    const { wrapper, settle } = open(printer)
    await settle()
    await settle()
    setupState.state = { ...setupState.state!, cursor: 'ready', op: null }
    await settle()
    expect(wrapper.findComponent({ name: 'SetupMoving' }).props('keyToo')).toBe(true)
    wrapper.destroy()
  })

  it('sends nothing to a device whose characters differ', async () => {
    const printer = new NewPrinter()
    const { wrapper, settle } = open(printer)
    await settle()
    await settle()
    await (wrapper.vm as any).theyDiffer()
    const before = printer.asked.length
    setupStopForKey()!.stop()
    await settle(7000)
    expect(printer.asked.slice(before).filter(a => a.path === '/printer/emergency_stop')).toHaveLength(0)
    wrapper.destroy()
  })
})

// KAN-15129: a comparison the printer has dropped is never left standing on the page.
describe('new characters after the printer dropped the comparison', () => {
  const compared = async () => {
    const printer = new NewPrinter()
    const opened = open(printer)
    await opened.settle()
    await opened.settle()
    const vm = opened.wrapper.vm as any
    expect(vm.phase).toBe('compare')
    expect(vm.code).toHaveLength(8)
    // The page reads the state every 2 s; by now it has read the characters its own screen shows.
    await opened.settle(2500)
    expect(setupState.state?.nearby?.code).toBe(vm.code)
    const compares = () => printer.asked.filter(a => a.path === `${SETUP}/driver/compare`).length
    return { ...opened, printer, vm, compares }
  }
  /** As after a claim that lapsed and was taken again: the printer keeps the device and shows nothing. */
  const drop = (printer: NewPrinter) => { (printer as any).compare = null }

  it('the claim holds but the characters are gone: compares anew, with other characters, which its screen shows', async () => {
    const { printer, vm, compares, settle, wrapper } = await compared()
    const before = vm.code
    const asked = compares()
    drop(printer)
    await settle(4000)
    await settle()

    expect(compares()).toBeGreaterThan(asked)
    expect(vm.code).toHaveLength(8)
    expect(vm.code).not.toBe(before)
    expect(printer.onScreen).toBe(vm.code)
    wrapper.destroy()
  })

  it('after "Not me" the refused device gets nothing by itself; a person\'s press starts it again', async () => {
    const { printer, vm, compares, settle, tid, wrapper } = await compared()
    const before = vm.code
    const away = (printer as any).away
    away.push({ who: 'laptop', clientId: printer.doc.driver.client_id, token: (printer as any).token, origin: (printer as any).origin, key: (printer as any).key, device: null, id: 'away_1' })
    printer.doc.driver = null
    drop(printer)
    const asked = compares()
    await settle(4000)
    await settle()
    expect(vm.phase).toBe('gate')
    await settle(60000)
    expect(compares()).toBe(asked)
    expect(printer.onScreen).toBeNull()

    away.splice(0)
    await tid('setup-gate-again').trigger('click')
    await settle()
    await settle()
    expect(vm.phase).toBe('compare')
    expect(vm.code).toHaveLength(8)
    expect(vm.code).not.toBe(before)
    wrapper.destroy()
  })

  it('"They match" tells the printer at once that this device has gone on', async () => {
    const { printer, tid, settle, wrapper } = await compared()
    const before = printer.asked.length
    await accept(tid)
    await settle()
    expect(printer.asked.slice(before).filter(a => a.path === `${SETUP}/driver/live`)).toMatchObject([{ method: 'POST', status: 200, args: { live: { step: 'language' } } }])
    wrapper.destroy()
  })
})

describe('a connection that fails', () => {
  it('ends the stop\'s own connection made for it too', async () => {
    let made: { stop: () => void } | null = null
    let ended: unknown = null
    const wrapper = mount(BluetoothSetupDialog, {
      propsData: {
        value: true,
        printer: MALLOW,
        connector: async (_: unknown, options: any): Promise<BleSetupResult> => {
          options.onTransport({ fetch: async () => new Response('{}') }, 'ab'.repeat(32), () => {})
          made = (wrapper.vm as any).stopClient
          ended = vi.spyOn(made!, 'stop')
          return { ok: false, reason: 'not-ready', message: '' }
        }
      },
      stubs: { VDialog: { template: '<div><slot /></div>' }, SetupStage: true, AppBtn: Btn, VBtn: Btn, VIcon: true, VProgressCircular: true, StopOctagon: true, FrameIcon: true },
      mocks: { $t: said }
    })
    await vi.dynamicImportSettled()
    await vi.advanceTimersByTimeAsync(0)
    expect(ended).toHaveBeenCalled()
    wrapper.destroy()
  })
})

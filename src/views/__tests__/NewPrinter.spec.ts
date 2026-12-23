import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import VueRouter from 'vue-router'
import Vue from 'vue'
import NewPrinter from '../NewPrinter.vue'
import { resetSetupState, setupState } from '@/services/muon-setup/state'
import en from '@/locales/en.yaml'

const client = vi.hoisted(() => ({
  start: vi.fn(),
  stop: vi.fn(),
  get: vi.fn(async () => null),
  post: vi.fn(async () => null),
  options: vi.fn(async () => ({ languages: [] }))
}))
vi.mock('@/services/muon-setup/client', () => ({ setupClient: () => client, createSetupClient: () => client, HOTSPOT_ADDRESS: '10.42.0.1' }))

// Hosted Control is simulated by giving the route: the page under test is on localhost, which is printer-served.
const hosted = vi.hoisted(() => ({ route: null as unknown, lan: { start: vi.fn(), stop: vi.fn(), get: vi.fn(async () => null) }, chosen: null as unknown }))
vi.mock('@/services/muon-setup/route', async importOriginal => {
  const real = await importOriginal<typeof import('@/services/muon-setup/route')>()
  return {
    ...real,
    resolveSetupRoute: (id: string, signal?: AbortSignal, sources?: unknown) => (hosted.route ? Promise.resolve(hosted.route) : real.resolveSetupRoute(id, signal, sources as never)),
    setupClientFor: (route: { kind: string } | null) => (route?.kind === 'lan' ? hosted.lan : client)
  }
})
vi.mock('@/services/muon-ble/nearby', () => ({ lookNearby: vi.fn(async () => hosted.chosen) }))

type Messages = Record<string, unknown>
const t = (key: string, params: Record<string, string> = {}): string => {
  const hit = key.split('.').reduce<unknown>((o, k) => (o as Messages | undefined)?.[k], en as Messages)
  return String(hit ?? key).replace(/\{(\w+)\}/g, (_, k) => params[k] ?? '')
}

Vue.use(VueRouter)

const STORES = { ios: 'https://apps.example/ios', android: 'https://apps.example/android' }
const stubs = {
  SetupWifiSteps: { props: { autoStart: Boolean }, template: '<div data-tid="wifi-steps-stub" :data-auto="String(autoStart)"><slot name="done" /></div>' },
  AppQrCode: { props: ['value'], template: '<div data-tid="qr-stub">{{ value }}</div>' },
  BluetoothSetupDialog: { props: ['printer', 'value', 'expect'], template: '<div data-tid="ble-dialog-stub">{{ printer.localName }}|{{ expect }}</div>' }
}

const mountPage = (props: Record<string, unknown> = { id: '8987' }) => mount(NewPrinter, {
  propsData: props,
  router: new VueRouter(),
  mocks: { $t: t },
  stubs
})
type Page = ReturnType<typeof mountPage>
const settled = async (wrapper: { vm: Vue }) => {
  await new Promise(resolve => setTimeout(resolve, 0))
  await wrapper.vm.$nextTick()
}
const tid = (wrapper: Page, id: string) => wrapper.find(`[data-tid="${id}"]`)
const identity = (body: unknown, ok = true) => vi.fn().mockResolvedValue({ ok, json: async () => body })
const press = async (wrapper: Page) => {
  await settled(wrapper)
  await tid(wrapper, 'new-printer-start').trigger('click')
  await settled(wrapper)
}
const PHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)'
const onDevice = (userAgent: string) => vi.stubGlobal('navigator', { userAgent, maxTouchPoints: 5, languages: ['en'] })
const EID = '3fa9c0de12ab34cd'

describe('the page behind the printer\'s QR code (/new and /printers/new/{id})', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    hosted.route = null
    hosted.chosen = null
    resetSetupState()
    client.get.mockImplementation(async () => null)
    // No answer from a printer unless a test gives one.
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('while the app is in no store: Set up here first, the app is coming, and no dead button', async () => {
    const wrapper = mountPage({})
    await settled(wrapper)
    expect(wrapper.text()).toContain('Set up your printer')
    expect(tid(wrapper, 'new-printer-start').text()).toBe('Set up here')
    expect(tid(wrapper, 'new-printer-start').classes()).toContain('lib-btn--pri')
    expect(tid(wrapper, 'new-printer-app').text()).toBe('The app for iPhone and Android is coming.')
    expect(tid(wrapper, 'new-printer-get-app').exists()).toBe(false)
    expect(tid(wrapper, 'new-printer-qr').exists()).toBe(false)
  })

  it('with the stores filled in: a phone gets its own store first, Set up here second', async () => {
    onDevice(PHONE_UA)
    const wrapper = mountPage({ stores: STORES })
    await settled(wrapper)
    expect(tid(wrapper, 'new-printer-get-app').attributes('href')).toBe(STORES.ios)
    expect(tid(wrapper, 'new-printer-start').classes()).not.toContain('lib-btn--pri')
  })

  it('with the stores filled in: a computer gets a code that carries the printer', async () => {
    const wrapper = mountPage({ stores: STORES, p: EID.toUpperCase() })
    await settled(wrapper)
    expect(tid(wrapper, 'qr-stub').text()).toBe(`https://control.muon3d.com/new?p=${EID}`)
  })

  it('on the printer\'s own Wi-Fi: no store button, the download needs mobile data, Set up here is the main one', async () => {
    onDevice(PHONE_UA)
    const wrapper = mountPage({ id: '8987', from: 'hotspot', stores: STORES })
    await settled(wrapper)
    expect(tid(wrapper, 'new-printer-get-app').exists()).toBe(false)
    expect(tid(wrapper, 'new-printer-start').classes()).toContain('lib-btn--pri')
    expect(tid(wrapper, 'new-printer-app').text()).toContain('use your mobile data')
  })

  it('names the printer once it says who it is, and the link\'s four digits before', async () => {
    const wrapper = mountPage({ id: '8987' })
    await settled(wrapper)
    expect(tid(wrapper, 'new-printer-name').text()).toContain('8987')
    setupState.state = { printer: { display: 'Walnut · 8987' }, capabilities: {} } as never
    await wrapper.vm.$nextTick()
    expect(tid(wrapper, 'new-printer-name').text()).toBe('Walnut · 8987')
  })

  it('says who is already setting it up, and offers to follow', async () => {
    setupState.state = {
      printer: { display: 'Walnut · 8987' },
      capabilities: { app_setup: 1 },
      driver: { kind: 'bluetooth', client_id: 'other', device: 'iphone', lapsed: false }
    } as never
    const wrapper = mountPage({})
    await settled(wrapper)
    expect(tid(wrapper, 'new-printer-held').text()).toBe('An iPhone is setting this printer up.')
    expect(tid(wrapper, 'new-printer-start').text()).toBe('Follow along')
  })

  it('Set up here goes straight into the steps when the printer served the page', async () => {
    vi.stubGlobal('fetch', identity({ result: { suffix: '8987' } }))
    const wrapper = mountPage({})
    await press(wrapper)
    expect(client.start).toHaveBeenCalledTimes(1)
    expect(tid(wrapper, 'wifi-steps-stub').attributes('data-auto')).toBe('true')
    wrapper.destroy()
    expect(client.stop).toHaveBeenCalledTimes(1)
  })

  it('a link for another printer says so and offers no set-up, by suffix or by EndpointId', async () => {
    vi.stubGlobal('fetch', identity({ result: { suffix: '367a', endpoint_id: 'ff'.repeat(32) } }))
    for (const props of [{ id: '8987' }, { p: EID }]) {
      const wrapper = mountPage(props)
      await settled(wrapper)
      expect(tid(wrapper, 'new-printer-mismatch').exists()).toBe(true)
      expect(tid(wrapper, 'new-printer-start').exists()).toBe(false)
    }
  })

  it('takes the printer the QR code names, whatever the case', async () => {
    vi.stubGlobal('fetch', identity({ result: { suffix: '8987', endpoint_id: EID + '0'.repeat(48) } }))
    const wrapper = mountPage({ p: EID.toUpperCase() })
    await settled(wrapper)
    expect(tid(wrapper, 'new-printer-mismatch').exists()).toBe(false)
  })

  it.each([
    ['a network error', () => vi.fn(async () => { throw new TypeError('Failed to fetch') })],
    ['an error status', () => identity({}, false)],
    ['no suffix field', () => identity({ result: { name: 'Walnut' } })]
  ])('%s leaves the printer unknown: set-up is allowed, but nothing starts by itself', async (_name, make) => {
    vi.stubGlobal('fetch', make())
    hosted.route = { kind: 'lan', origin: 'https://abc.muonlan.net', suffix: '' }
    const wrapper = mountPage({ id: '8987' })
    await press(wrapper)
    expect(tid(wrapper, 'wifi-steps-stub').attributes('data-auto')).toBe('false')
    wrapper.destroy()
  })

  it('holds Set up here until the look settles, and drops the look when the page goes', async () => {
    let signal: AbortSignal | undefined
    vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) => new Promise((_resolve, reject) => {
      signal = init?.signal as AbortSignal
      signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
    })))
    const wrapper = mountPage({ id: '8987' })
    await wrapper.vm.$nextTick()
    expect((tid(wrapper, 'new-printer-start').element as HTMLButtonElement).disabled).toBe(true)
    wrapper.destroy()
    expect(signal?.aborted).toBe(true)
  })

  it('a set-up printer shows done with an Open link, only once the identity matches', async () => {
    client.get.mockImplementation(async () => {
      setupState.state = { state: 'complete', printer: { name: 'Walnut' } } as never
      return setupState.state as never
    })
    let wrapper = mountPage()
    await settled(wrapper)
    expect(tid(wrapper, 'wifi-steps-stub').exists()).toBe(true)
    resetSetupState()
    vi.stubGlobal('fetch', identity({ result: { suffix: '8987' } }))
    wrapper = mountPage()
    await settled(wrapper)
    expect(tid(wrapper, 'new-printer-open').text()).toBe('Open Walnut')
  })

  it('hosted, over the LAN: set-up goes through the LAN client', async () => {
    hosted.route = { kind: 'lan', origin: 'https://abc.muonlan.net', suffix: '8987' }
    const wrapper = mountPage()
    await press(wrapper)
    expect(hosted.lan.start).toHaveBeenCalledTimes(1)
    expect(client.start).not.toHaveBeenCalled()
  })

  it('hosted, over Bluetooth: opens the set-up for the printer picked, and passes the link\'s id on', async () => {
    hosted.route = { kind: 'bluetooth', printer: null }
    hosted.chosen = { localName: 'walnut-8987', display: '', held: false }
    const wrapper = mountPage({ p: EID })
    await press(wrapper)
    expect(tid(wrapper, 'ble-dialog-stub').text()).toBe(`walnut-8987|${EID}`)
  })

  it('a printer picked in the chooser that is another one is refused', async () => {
    hosted.route = { kind: 'bluetooth', printer: null }
    hosted.chosen = { localName: 'boxwood-367a', display: '', held: false }
    const wrapper = mountPage({ id: '8987' })
    await press(wrapper)
    expect(tid(wrapper, 'ble-dialog-stub').exists()).toBe(false)
    expect(wrapper.text()).toContain('367A')
  })

  it('nothing reaches the printer: a phone without Bluetooth is told to join its Wi-Fi', async () => {
    onDevice(PHONE_UA)
    hosted.route = { kind: 'none' }
    const wrapper = mountPage({ p: EID })
    await press(wrapper)
    expect(tid(wrapper, 'new-printer-unreachable').text()).toContain('starts with Muon-')
    expect(tid(wrapper, 'new-printer-retry').exists()).toBe(true)
  })
})

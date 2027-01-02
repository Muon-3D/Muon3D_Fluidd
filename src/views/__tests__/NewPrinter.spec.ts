import { enableAutoDestroy, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import VueRouter from 'vue-router'
import Vue from 'vue'
import SetupFrame from '@/components/muon-setup/SetupFrame.vue'
import NewPrinter from '../NewPrinter.vue'
import { resetSetupState, setupState } from '@/services/muon-setup/state'
import stage from '@/locales/setup-stage/en.yaml'
import en from '@/locales/en.yaml'
import { dismissStop, stopState } from '@/services/control/emergency-stop'
import { setupStopForKey } from '@/services/muon-setup/stop-key'

const client = vi.hoisted(() => ({
  start: vi.fn(),
  stop: vi.fn(),
  release: vi.fn(async () => {}),
  stopTarget: vi.fn(() => null),
  learnPrinter: vi.fn(async () => {}),
  get: vi.fn(async () => null),
  post: vi.fn(async () => null),
  options: vi.fn(async () => ({ languages: [] }))
}))
vi.mock('@/services/muon-setup/client', () => ({ setupClient: () => client, createSetupClient: () => client }))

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
// What the list knows, and the move on the printer's own address.
const listed = vi.hoisted(() => ({ page: null as string | null, moves: vi.fn(async () => false) }))
vi.mock('@/services/muon-setup/arrival', async importOriginal => ({ ...await importOriginal<object>(), normalPageFor: () => listed.page, moveToNormalPage: listed.moves }))
vi.mock('@/services/muon-ble/nearby', () => ({ lookNearby: vi.fn(async () => hosted.chosen), nearbyState: { printers: [] } }))

type Messages = Record<string, unknown>
const t = (key: string, params: Record<string, string> = {}): string => {
  const hit = key.split('.').reduce<unknown>((o, k) => (o as Messages | undefined)?.[k], (key.startsWith('app.muon.stage.') ? stage : en) as Messages)
  return String(hit ?? key).replace(/\{(\w+)\}/g, (_, k) => params[k] ?? '')
}

Vue.use(VueRouter)
// A page left up would answer the next test's printer too.
enableAutoDestroy(afterEach)
afterEach(() => { dismissStop() })

const mountPage = (props: Record<string, unknown> = { id: '8987' }, router = new VueRouter()) => mount(NewPrinter, {
  propsData: props,
  router,
  mocks: { $t: t },
  stubs: {
    SetupWifiSteps: { components: { SetupFrame }, template: '<setup-frame view="hot" tid="wifi-steps-stub"><template #body><slot name="done" /></template></setup-frame>' },
    SetupStage: true,
    BluetoothSetupDialog: { props: ['printer', 'value'], template: '<div data-tid="ble-dialog-stub">{{ printer.localName }}</div>' }
  }
})
const settled = async (wrapper: { vm: Vue }) => {
  await new Promise(resolve => setTimeout(resolve, 0))
  await wrapper.vm.$nextTick()
}

describe('the new-printer start page (frame 2.22f / 2.22j)', () => {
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

  it('shows the heading, the printer and the route through set-up', () => {
    const page = mountPage()
    expect(page.find('.setup-frame header').text()).toContain('MUON3D')
    expect(page.find('h1').text()).toContain('Find your M1')
    expect(page.text()).toContain('Looking for printer 8987')
    expect(page.findAll('.progress span').wrappers.map(el => el.text())).toEqual(['Find', 'Yours', 'Wi-Fi', 'Name', 'Account', 'Ready'])
    expect(page.text()).toContain('Anyone nearby can set up a new printer. You can lock it later in Settings.')
    expect(page.find('footer').text()).toContain('Not now')
  })

  it('does not say Bluetooth just because the browser has it: only a real Bluetooth link does', async () => {
    vi.stubGlobal('navigator', { ...navigator, bluetooth: {} })
    const wrapper = mountPage()
    await settled(wrapper)
    expect(wrapper.text()).toContain('Connected on this network')
    expect(wrapper.text()).not.toContain('Connected over Bluetooth')
  })

  it('from=hotspot: identifies the hotspot by name', () => {
    setupState.state = { hotspot: { ssid: 'Muon-8987' } } as never
    const wrapper = mountPage({ id: '8987', from: 'hotspot' })
    const row = wrapper.find('[data-tid="new-printer-connection"]').text()
    expect(row).toContain("Connected through the printer's hotspot")
    expect(row).toContain('Muon-8987')
    expect(wrapper.text()).not.toContain('Pick the network')
  })

  describe('the printer identity check', () => {
    const identity = (body: unknown, ok = true) => vi.fn().mockResolvedValue({ ok, json: async () => body })
    const settle = async (wrapper: ReturnType<typeof mountPage>) => {
      await new Promise(resolve => setTimeout(resolve, 0))
      await wrapper.vm.$nextTick()
    }
    const mismatch = (wrapper: ReturnType<typeof mountPage>) => wrapper.find('[data-tid="new-printer-mismatch"]').exists()
    const canStart = (wrapper: ReturnType<typeof mountPage>) => wrapper.find('[data-tid="new-printer-start"]').exists()

    it('asks /server/muon/identity exactly once, on load', async () => {
      const fetch = identity({ result: { suffix: '8987' } })
      vi.stubGlobal('fetch', fetch)
      const wrapper = mountPage({ id: '8987' })
      await settle(wrapper)
      expect(fetch).toHaveBeenCalledTimes(1)
      expect(fetch.mock.calls[0][0]).toBe('/server/muon/identity')
    })

    it('matches whatever the case: lowercase link, uppercase printer', async () => {
      vi.stubGlobal('fetch', identity({ result: { suffix: '8A7F' } }))
      const wrapper = mountPage({ id: '8a7f' })
      await settle(wrapper)
      expect(mismatch(wrapper)).toBe(false)
      expect(canStart(wrapper)).toBe(true)
    })

    it('matches whatever the case: uppercase link, lowercase printer', async () => {
      vi.stubGlobal('fetch', identity({ result: { suffix: '8a7f' } }))
      const wrapper = mountPage({ id: '8A7F' })
      await settle(wrapper)
      expect(mismatch(wrapper)).toBe(false)
      expect(canStart(wrapper)).toBe(true)
    })

    it('a link for another printer says so and offers no Start set-up', async () => {
      vi.stubGlobal('fetch', identity({ result: { suffix: '367a' } }))
      const wrapper = mountPage({ id: '8987' })
      await settle(wrapper)
      const note = wrapper.find('[data-tid="new-printer-mismatch"]').text()
      expect(note).toContain('8987')
      expect(note).toContain('367A')
      expect(canStart(wrapper)).toBe(false)
      ;(wrapper.vm as unknown as { start: () => void }).start()
      expect(client.start).not.toHaveBeenCalled()
    })

    it.each([
      ['a network error', () => vi.fn(async () => { throw new TypeError('Failed to fetch') })],
      ['an error status', () => identity({}, false)],
      ['no suffix field', () => identity({ result: { name: 'Walnut' } })],
      ['a bad suffix', () => identity({ result: { suffix: 'nope' } })]
    ])('%s leaves the suffix unknown and allows set-up', async (_name, make) => {
      vi.stubGlobal('fetch', make())
      const wrapper = mountPage({ id: '8987' })
      await settle(wrapper)
      expect(mismatch(wrapper)).toBe(false)
      expect(canStart(wrapper)).toBe(true)
    })

    it('a renamed printer is no mismatch: of the name only the four characters after it count', async () => {
      vi.stubGlobal('fetch', identity({ result: { suffix: '8987', name: 'Lab 2024' } }))
      setupState.state = { printer: { name: 'Lab 2024', display: 'Lab 2024 · 8987' }, hotspot: { ssid: 'x' } } as never
      const wrapper = mountPage({ id: '8987' })
      await settle(wrapper)
      expect(mismatch(wrapper)).toBe(false)
      expect(canStart(wrapper)).toBe(true)
    })
  })

  it('Not now goes back to Printers and does not start anything', () => {
    const wrapper = mountPage()
    const link = wrapper.find('[data-tid="new-printer-not-now"]')
    expect(link.attributes('href')).toBe('#/')
    expect(client.start).not.toHaveBeenCalled()
  })

  it.each([
    ['another printer answers at the page', { kind: 'origin', suffix: '1111' }],
    ['no way is proven yet', { kind: 'bluetooth', printer: null }]
  ])('sends the stop to no other printer: %s', async (_name, route) => {
    hosted.route = route
    const wrapper = mountPage()
    await settled(wrapper)
    setupStopForKey()!.stop()
    await settled(wrapper)
    expect(client.stopTarget).not.toHaveBeenCalled()
    expect(stopState.why).toBe('unsent')
    wrapper.destroy()
  })

  it('shows no stop, and keeps the stop key at every step, also before Start and before a Bluetooth link', async () => {
    hosted.route = { kind: 'bluetooth', printer: null }
    const wrapper = mountPage()
    expect(wrapper.find('[data-tid="setup-estop"]').exists()).toBe(false)
    expect(setupStopForKey()).toBeDefined()
    await settled(wrapper)
    expect(wrapper.find('[data-tid="setup-estop"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('Emergency stop')
    expect(setupStopForKey()).toBeDefined()
    wrapper.destroy()
  })

  it('a reloaded page goes on with the set-up it holds', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ result: { suffix: '8987' } }) }))
    client.get.mockImplementation(async () => {
      setupState.state = { state: 'in_progress', printer: { name: 'Walnut' }, driver: { kind: 'web', client_id: setupState.local.clientId } } as never
      return setupState.state as never
    })
    const wrapper = mountPage()
    await settled(wrapper)
    await settled(wrapper)
    expect(client.start).toHaveBeenCalledTimes(1)
    wrapper.destroy()
  })

  it('routes away immediately and releases only on destruction', async () => {
    const router = new VueRouter()
    const push = vi.spyOn(router, 'push').mockResolvedValue(undefined)
    const wrapper = mountPage({ id: '8987' }, router)
    await settled(wrapper)
    await wrapper.get('[data-tid="new-printer-start"]').trigger('click')
    setupState.state = { state: 'new' } as never
    wrapper.vm.close()
    expect(client.release).not.toHaveBeenCalled()
    expect(push).toHaveBeenCalledWith('/')
    wrapper.destroy()
    expect(client.release).toHaveBeenCalledOnce()
  })

  it('Start set-up starts the muon-setup client and shows the walkthrough', async () => {
    const wrapper = mountPage()
    await settled(wrapper)
    await wrapper.find('[data-tid="new-printer-start"]').trigger('click')
    expect(client.start).toHaveBeenCalledTimes(1)
    expect(wrapper.find('[data-tid="wifi-steps-stub"]').exists()).toBe(true)
    expect(wrapper.find('[data-tid="new-printer-start"]').exists()).toBe(false)
    wrapper.destroy()
    expect(client.stop).toHaveBeenCalledTimes(1)
  })

  const identityOk = (suffix: string) => vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ result: { suffix } }) }))
  const completeState = () => client.get.mockImplementation(async () => {
    setupState.state = { state: 'complete', printer: { name: 'Walnut' } } as never
    return setupState.state as never
  })

  it('an already set-up printer, once the identity matches, shows the walkthrough (set-up done), not Start set-up', async () => {
    identityOk('8987')
    completeState()
    const wrapper = mountPage()
    await settled(wrapper)
    expect(wrapper.find('[data-tid="new-printer-start"]').exists()).toBe(false)
    expect(wrapper.find('[data-tid="wifi-steps-stub"]').exists()).toBe(true)
  })

  it('a set-up printer does not show its done card before the identity matches, or for another printer', async () => {
    completeState()
    let wrapper = mountPage()
    await settled(wrapper)
    expect(wrapper.find('[data-tid="wifi-steps-stub"]').exists()).toBe(false)
    identityOk('367a')
    wrapper = mountPage()
    await settled(wrapper)
    expect(wrapper.find('[data-tid="wifi-steps-stub"]').exists()).toBe(false)
    expect(wrapper.find('[data-tid="new-printer-mismatch"]').exists()).toBe(true)
  })

  it('the done slot is an Open <name> link to the printer', async () => {
    setupState.state = { state: 'complete', printer: { name: 'Walnut' } } as never
    identityOk('8987')
    const wrapper = mount(NewPrinter, {
      propsData: { id: '8987' },
      router: new VueRouter(),
      mocks: { $t: t },
      stubs: { SetupStage: true, SetupWifiSteps: { template: '<div><slot name="done" /></div>' }, FrameIcon: true }
    })
    await settled(wrapper as never)
    const open = wrapper.find('[data-tid="new-printer-open"]')
    expect(open.text()).toBe('Open Walnut')
    expect(open.attributes('href')).toMatch(/\/$/)
  })

  describe('auto-start of the walkthrough Start is gated on the identity check', () => {
    const mountStub = () => mount(NewPrinter, {
      propsData: { id: '8987' },
      router: new VueRouter(),
      mocks: { $t: t },
      stubs: { SetupStage: true, SetupWifiSteps: { props: { autoStart: Boolean }, template: '<div :data-auto="String(autoStart)" />' }, FrameIcon: true }
    })
    const auto = async (wrapper: ReturnType<typeof mountStub>) => {
      await settled(wrapper as never) // Start waits for the identity look (KAN-9493)
      await wrapper.find('[data-tid="new-printer-start"]').trigger('click')
      await settled(wrapper as never)
      return wrapper.find('[data-auto]').attributes('data-auto')
    }

    it('is on when the identity matches', async () => {
      identityOk('8987')
      expect(await auto(mountStub())).toBe('true')
    })

    it('is off for an unknown identity (no answer): the person presses the walkthrough Start', async () => {
      expect(await auto(mountStub())).toBe('false')
    })

    it('is off, and the mismatch shows, when the identity is another printer', async () => {
      identityOk('367a')
      const wrapper = mountStub()
      await settled(wrapper as never)
      // Start is gone for a mismatch; the walk, if it were open, would not auto-start.
      expect(wrapper.find('[data-tid="new-printer-mismatch"]').exists()).toBe(true)
      expect(wrapper.find('[data-auto]').exists()).toBe(false)
    })
  })

  describe('the identity check and the page going away (KAN-9493)', () => {
    it('holds Start until the check settles', async () => {
      let answer: (r: unknown) => void = () => undefined
      vi.stubGlobal('fetch', vi.fn(() => new Promise(resolve => { answer = resolve })))
      const wrapper = mountPage({ id: '8987' })
      await wrapper.vm.$nextTick()
      const start = () => wrapper.find('[data-tid="new-printer-start"]')
      expect((start().element as HTMLButtonElement).disabled).toBe(true)
      await start().trigger('click')
      expect(client.start).not.toHaveBeenCalled()
      answer({ ok: true, json: async () => ({ result: { suffix: '367a' } }) })
      await settled(wrapper)
      expect(start().exists()).toBe(false) // a mismatch: Start is gone, not flickering
      expect(wrapper.find('[data-tid="new-printer-mismatch"]').exists()).toBe(true)
    })

    it('aborts the identity fetch when the page is left', async () => {
      let signal: AbortSignal | undefined
      vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) => new Promise((_resolve, reject) => {
        signal = init?.signal as AbortSignal
        signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
      })))
      const wrapper = mountPage({ id: '8987' })
      await wrapper.vm.$nextTick()
      expect(signal?.aborted).toBe(false)
      wrapper.destroy()
      expect(signal?.aborted).toBe(true)
    })
  })

  describe('hosted Control (KAN-9493)', () => {
    it('on this network, in a browser without Bluetooth: its own Wi-Fi by name, and no Start that the printer would refuse', async () => {
      hosted.route = { kind: 'lan', origin: 'https://abc.muonlan.net', suffix: '8987' }
      const wrapper = mountPage({ id: '8987' })
      await settled(wrapper)
      expect(wrapper.text()).toContain('Connected on this network')
      expect(wrapper.find('[data-tid="new-printer-start"]').exists()).toBe(false)
      expect(wrapper.get('[data-tid="setup-own-wifi-name"]').text()).toContain(t('app.muon.setup.own_wifi.password'))
      expect(wrapper.find('[data-tid="setup-own-wifi-name"]').text()).toContain('starts with Muon- and ends with 8987')
      setupState.state = { printer: { name: 'Walnut' }, hotspot: { ssid: 'Muon-walnut-8987' } } as never
      await wrapper.vm.$nextTick()
      expect(wrapper.find('[data-tid="setup-own-wifi-name"]').text()).toContain('Muon-walnut-8987')
      expect(client.start).not.toHaveBeenCalled()
      wrapper.destroy()
    })

    it('over Bluetooth with a printer already heard: says Found nearby until a link is held, then Connected over Bluetooth', async () => {
      const printer = { localName: 'walnut-8987', display: 'Walnut · 8987', held: false }
      hosted.route = { kind: 'bluetooth', printer }
      const wrapper = mountPage({ id: '8987' })
      await settled(wrapper)
      expect(wrapper.text()).toContain('Anyone nearby can set up a new printer.')
      expect(wrapper.text()).toContain('Found nearby, just now')
      expect(wrapper.text()).not.toContain('Connected over Bluetooth')
      printer.held = true
      hosted.route = { kind: 'bluetooth', printer: { ...printer } }
      const held = mountPage({ id: '8987' })
      await settled(held)
      expect(held.text()).toContain('Connected over Bluetooth')
    })

    it('Start over Bluetooth opens the Bluetooth set-up for the heard printer and starts no LAN or page client', async () => {
      hosted.route = { kind: 'bluetooth', printer: { localName: 'walnut-8987', display: '', held: false } }
      const wrapper = mountPage({ id: '8987' })
      await settled(wrapper)
      await wrapper.find('[data-tid="new-printer-start"]').trigger('click')
      await settled(wrapper)
      expect(wrapper.find('[data-tid="ble-dialog-stub"]').text()).toBe('walnut-8987')
      expect(client.start).not.toHaveBeenCalled()
      expect(hosted.lan.start).not.toHaveBeenCalled()
    })

    it('retains the closed dialog for release and mounts a fresh one on the next start', async () => {
      hosted.route = { kind: 'bluetooth', printer: { localName: 'walnut-8987', display: '' } }
      const wrapper = mountPage({ id: '8987' })
      await settled(wrapper)
      const start = () => wrapper.get('[data-tid="new-printer-start"]').trigger('click')
      await start()
      const first = wrapper.get('[data-tid="ble-dialog-stub"]').element
      await wrapper.setData({ btOpen: false })
      expect(wrapper.get('[data-tid="ble-dialog-stub"]').element).toBe(first)
      await start()
      expect(wrapper.get('[data-tid="ble-dialog-stub"]').element).not.toBe(first)
    })

    it('Start with none heard asks the chooser; the printer it picks is used when it is this one', async () => {
      hosted.route = { kind: 'bluetooth', printer: null }
      hosted.chosen = { localName: 'walnut-8987', display: '', held: false }
      const wrapper = mountPage({ id: '8987' })
      await settled(wrapper)
      await wrapper.find('[data-tid="new-printer-start"]').trigger('click')
      await settled(wrapper)
      expect(wrapper.find('[data-tid="ble-dialog-stub"]').exists()).toBe(true)
    })

    it('a printer picked in the chooser that is another one is refused with the mismatch note', async () => {
      hosted.route = { kind: 'bluetooth', printer: null }
      hosted.chosen = { localName: 'boxwood-367a', display: '', held: false }
      const wrapper = mountPage({ id: '8987' })
      await settled(wrapper)
      await wrapper.find('[data-tid="new-printer-start"]').trigger('click')
      await settled(wrapper)
      expect(wrapper.find('[data-tid="ble-dialog-stub"]').exists()).toBe(false)
      expect(wrapper.find('[data-tid="new-printer-unreachable"]').text()).toContain('367A')
    })

    it('a closed chooser starts nothing and says nothing', async () => {
      hosted.route = { kind: 'bluetooth', printer: null }
      const wrapper = mountPage({ id: '8987' })
      await settled(wrapper)
      await wrapper.find('[data-tid="new-printer-start"]').trigger('click')
      await settled(wrapper)
      expect(wrapper.find('[data-tid="ble-dialog-stub"]').exists()).toBe(false)
      expect(wrapper.find('[data-tid="new-printer-unreachable"]').exists()).toBe(false)
    })

    const row = (wrapper: ReturnType<typeof mountPage>) => wrapper.find('[data-tid="new-printer-connection"]')

    it('with no route yet, or none any more, the page shows its waiting line and keeps the stop', async () => {
      // `route` is null on first paint, while the look runs, and again when the page turns to another printer.
      hosted.route = null
      vi.stubGlobal('fetch', vi.fn(() => new Promise(() => undefined)))
      const wrapper = mountPage({ id: '8987', printer: 'a'.repeat(64) })
      await wrapper.vm.$nextTick()
      expect(row(wrapper).text()).toContain('Looking for printer 8987')
      expect(wrapper.find('[data-tid="new-printer-mismatch"]').exists()).toBe(false)
      expect(wrapper.find('[data-tid="setup-estop"]').exists()).toBe(false)
      await wrapper.setProps({ id: '9a7c' })
      await wrapper.vm.$nextTick()
      expect(row(wrapper).text()).toContain('Looking for printer 9A7C')
      expect(wrapper.find('[data-tid="setup-estop"]').exists()).toBe(false)
      wrapper.destroy()
    })

    it('while the look is still running the row says it is looking, with no tick', async () => {
      hosted.route = null
      vi.stubGlobal('fetch', vi.fn(() => new Promise(() => undefined)))
      const wrapper = mountPage({ id: '8987' })
      await wrapper.vm.$nextTick()
      expect(row(wrapper).text()).toContain('Looking for printer 8987')
      expect(row(wrapper).text()).not.toContain('Connected')
      expect(row(wrapper).find('.is-ok').exists()).toBe(false)
      wrapper.destroy()
    })

    it('nothing reached: the row says Not found yet with no tick, and Try again looks again', async () => {
      hosted.route = { kind: 'none' }
      const wrapper = mountPage({ id: '8987' })
      await settled(wrapper)
      expect(row(wrapper).text()).toContain('Not found yet')
      expect(row(wrapper).text()).not.toContain('Connected')
      expect(row(wrapper).find('.is-ok').exists()).toBe(false)
      hosted.route = { kind: 'lan', origin: 'https://abc.muonlan.net', suffix: '8987' }
      await wrapper.find('[data-tid="new-printer-retry"]').trigger('click')
      await settled(wrapper)
      expect(row(wrapper).text()).toContain('Connected on this network')
      expect(row(wrapper).find('.is-ok').exists()).toBe(true)
      expect(wrapper.find('[data-tid="new-printer-retry"]').exists()).toBe(false)
      wrapper.destroy()
    })

    it('Bluetooth with nothing heard yet: no claim that anything was found, no tick', async () => {
      hosted.route = { kind: 'bluetooth', printer: null }
      const wrapper = mountPage({ id: '8987' })
      await settled(wrapper)
      expect(row(wrapper).text()).toContain('Pick the printer over Bluetooth when you press Search')
      expect(row(wrapper).text()).not.toContain('Found nearby')
      expect(row(wrapper).find('.is-ok').exists()).toBe(false)
      wrapper.destroy()
    })

    it('nothing reaches the printer: says so and offers no Start (never the relay)', async () => {
      hosted.route = { kind: 'none' }
      const wrapper = mountPage({ id: '8987' })
      await settled(wrapper)
      expect(wrapper.find('[data-tid="new-printer-start"]').exists()).toBe(false)
      expect(wrapper.find('[data-tid="new-printer-unreachable"]').text()).toContain('Is it switched on?')
    })
  })
})

describe('another printer at the address', () => {
  it('gets no stop from this page, and the page says so', async () => {
    hosted.route = { kind: 'origin', suffix: '8987' }
    client.learnPrinter.mockImplementationOnce(async () => true as never)
    const wrapper = mountPage()
    await settled(wrapper)
    await settled(wrapper)
    expect(wrapper.find('[data-tid="new-printer-other-there"]').text()).toContain('Another printer answers at that address')
    expect((wrapper.vm as any).wayClient).toBeNull()
    wrapper.destroy()
    hosted.route = null
  })
})

describe('a chosen printer', () => {
  const CHOSEN = 'ab'.repeat(32)
  afterEach(() => { vi.unstubAllGlobals(); hosted.route = null })

  it('says that another printer answers where the full id is another, and offers no start', async () => {
    vi.clearAllMocks()
    resetSetupState()
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ result: { suffix: '8987', endpoint_id: 'cd'.repeat(32) } }) })))
    const wrapper = mountPage({ id: '8987', printer: CHOSEN })
    await settled(wrapper)
    await settled(wrapper)
    expect(wrapper.find('[data-tid="new-printer-other-there"]').exists()).toBe(true)
    expect(wrapper.find('[data-tid="new-printer-start"]').exists()).toBe(false)
    expect(wrapper.find('[data-tid="new-printer-walk"]').exists()).toBe(false)
    expect((wrapper.vm as any).wayClient).toBeNull()
    expect(client.start).not.toHaveBeenCalled()
    wrapper.destroy()
  })

  it('a device on the network with a copied id gets no set-up from this page: no start, no walk, nothing posted', async () => {
    vi.clearAllMocks()
    resetSetupState()
    hosted.route = { kind: 'lan', origin: 'http://192.168.1.20', suffix: '8987' }
    const wrapper = mountPage({ id: '8987', printer: CHOSEN })
    await settled(wrapper)
    expect(wrapper.find('[data-tid="new-printer-start"]').exists()).toBe(false)
    expect(wrapper.find('[data-tid="new-printer-walk"]').exists()).toBe(false)
    expect(hosted.lan.start).not.toHaveBeenCalled()
    expect(client.post).not.toHaveBeenCalled()
    wrapper.destroy()
  })
})

describe('the check who is at the address, which the steps ask before a Wi-Fi password', () => {
  afterEach(() => { hosted.route = null; vi.unstubAllGlobals() })

  const FULL = 'ab'.repeat(32)
  const OTHER = 'cd'.repeat(32)
  const ask = async (kind: string, answer: () => Promise<Response>, printer = '') => {
    resetSetupState()
    hosted.route = { kind, origin: 'http://192.168.1.20', suffix: '8987' }
    const wrapper = mountPage({ id: '8987', printer })
    await settled(wrapper)
    vi.stubGlobal('fetch', vi.fn(answer))
    return (wrapper.vm as any).checkPrinter()
  }
  const saying = (identity: object) => async () => new Response(JSON.stringify({ result: identity }))

  it.each([
    ['its four characters', { suffix: '8987' }, '', 'match'],
    ['other four characters', { suffix: '367a' }, '', 'mismatch'],
    ['nothing of who it is', {}, '', 'unknown'],
    ['an id alone, where only the four characters are known', { endpoint_id: FULL }, '', 'unknown'],
    ['the full id that is wanted', { suffix: '8987', endpoint_id: FULL }, FULL, 'match'],
    ['another full id', { suffix: '8987', endpoint_id: OTHER }, FULL, 'mismatch'],
    ['no full id where one is wanted', { suffix: '8987' }, FULL, 'unknown']
  ])('the address says %s', async (_, identity, wanted, expected) => {
    expect([await ask('origin', saying(identity), wanted), await ask('lan', saying(identity), wanted)]).toEqual([expected, expected])
  })

  it.each(['origin', 'lan'])('no answer, or none within 3 s, says nothing of who it is (%s)', async kind => {
    expect(await ask(kind, async () => { throw new TypeError('Failed to fetch') })).toBe('unknown')
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      resetSetupState()
      hosted.route = { kind, origin: 'http://192.168.1.20', suffix: '8987' }
      const wrapper = mountPage()
      await vi.advanceTimersByTimeAsync(0)
      vi.stubGlobal('fetch', vi.fn((_: string, init: RequestInit) => new Promise((_resolve, reject) => {
        init.signal!.addEventListener('abort', () => reject(new DOMException('', 'AbortError')))
      })))
      const found = (wrapper.vm as any).checkPrinter()
      await vi.advanceTimersByTimeAsync(3000)
      expect(await found).toBe('unknown')
    } finally { vi.useRealTimers() }
  })
})

describe('a printer that is set up already', () => {
  const done = (display = 'Mallow · 8987') => ({ state: 'complete', needs_press: false, driver: null, printer: { name: 'Mallow', display } }) as never
  const open = async (route: unknown, state: unknown = done(), own?: () => Promise<never>) => {
    vi.clearAllMocks()
    resetSetupState()
    hosted.route = route
    const router = new VueRouter()
    const replace = vi.spyOn(router, 'replace')
    // At the page's own address the printer says what the page holds, unless a test has it say something else.
    client.get.mockImplementation(async () => own ? own() : state as never)
    const wrapper = mount(NewPrinter, { propsData: { id: '8987' }, router, mocks: { $t: t }, stubs: { SetupStage: true, SetupWifiSteps: { template: '<div data-tid="wifi-steps-stub" />' }, FrameIcon: true, BluetoothSetupDialog: true, VProgressCircular: true } })
    await settled(wrapper)
    setupState.state = state as never
    await settled(wrapper)
    await settled(wrapper)
    return { wrapper, replace }
  }
  const stop = (wrapper: ReturnType<typeof mountPage>) => wrapper.find('[data-tid="setup-estop"]').exists()
  const link = (wrapper: ReturnType<typeof mountPage>) => wrapper.find('[data-tid="new-printer-open"]')
  afterEach(() => { listed.page = null; hosted.route = null; client.get.mockImplementation(async () => null) })

  describe('at the page\'s own address the printer is asked once more too', () => {
    const own = { kind: 'origin', suffix: '8987' }
    beforeEach(() => { setupState.local.droveSetup = false })

    it('the state came from the printer Control has open, and this one is not set up: the page stays', async () => {
      const fresh = { state: 'new', driver: null, printer: { name: 'Mallow', display: 'Mallow · 8987' } }
      const { wrapper } = await open(own, done(), async () => { setupState.state = fresh as never; return fresh as never })
      expect(listed.moves).not.toHaveBeenCalled()
      expect(wrapper.find('[data-tid="new-printer-intro"]').exists()).toBe(true)
      expect(wrapper.find('[data-tid="new-printer-moving"]').exists()).toBe(false)
    })

    it('it says nothing: the page stays', async () => {
      const { wrapper } = await open(own, done(), async () => null as never)
      expect(listed.moves).not.toHaveBeenCalled()
      expect(wrapper.find('[data-tid="new-printer-moving"]').exists()).toBe(false)
    })

    it('a page left meanwhile does not move', async () => {
      const answers: Array<(state: unknown) => void> = []
      const { wrapper } = await open(own, done(), () => new Promise<never>(resolve => { answers.push(resolve as never) }))
      wrapper.destroy()
      answers.forEach(answer => answer(done()))
      await new Promise(resolve => setTimeout(resolve, 0))
      expect(answers.length).toBeGreaterThan(1)
      expect(listed.moves).not.toHaveBeenCalled()
    })
  })

  it('at the page\'s own address: moves to its own page', async () => {
    listed.moves.mockImplementationOnce(() => new Promise<boolean>(() => {}))
    const { wrapper } = await open({ kind: 'origin', suffix: '8987' })
    expect(listed.moves.mock.calls).toEqual([[{ name: 'Mallow', suffix: '8987' }, expect.any(Function)]])
    expect(wrapper.find('[data-tid="new-printer-walk"]').exists()).toBe(false)
    expect(stop(wrapper)).toBe(false)
    wrapper.destroy()
  })

  it('at the page\'s own address with nobody signed in: stays, with the stop', async () => {
    const { wrapper } = await open({ kind: 'origin', suffix: '8987' })
    expect(wrapper.find('[data-tid="new-printer-walk"]').exists()).toBe(true)
    expect(stop(wrapper)).toBe(true)
    wrapper.destroy()
  })

  it('at its own address whose identity did not answer: moves on, and nothing offers a set-up', async () => {
    listed.moves.mockImplementationOnce(() => new Promise<boolean>(() => {}))
    const { wrapper } = await open({ kind: 'origin', suffix: '' })
    expect(listed.moves).toHaveBeenCalledTimes(1)
    expect(wrapper.find('[data-tid="new-printer-start"]').exists()).toBe(false)
    wrapper.destroy()
  })

  it('at its own address without identity and nobody signed in: the stop, over that address', async () => {
    const { wrapper } = await open({ kind: 'origin', suffix: '' })
    expect(stop(wrapper)).toBe(true)
    expect(wrapper.findComponent({ name: 'SetupStop' }).props('client')).toBeTruthy()
    wrapper.destroy()
  })

  // The address can be another printer's page, serving this link: only a state that names this one makes it this one.
  it.each([
    ['names another printer', done('Walnut · 367a'), true],
    ['names no printer', { state: 'complete', needs_press: false, driver: null, printer: { name: 'Walnut' } }, false]
  ])('at its own address, identity silent, a state that %s: no move, no stop', async (_, state, banner) => {
    const { wrapper } = await open({ kind: 'origin', suffix: '' }, state)
    expect(listed.moves).not.toHaveBeenCalled()
    expect(stop(wrapper)).toBe(false)
    expect(wrapper.find('[data-tid="new-printer-walk"]').exists()).toBe(false)
    expect(wrapper.find('[data-tid="new-printer-start"]').exists()).toBe(false)
    expect(wrapper.find('[data-tid="new-printer-mismatch"]').exists()).toBe(banner)
    client.stopTarget.mockClear()
    setupStopForKey()!.stop()
    expect(client.stopTarget).not.toHaveBeenCalled()
    expect(stopState.why).toBe('unsent')
    wrapper.destroy()
  })

  it('at its own address, identity silent, a state with no name: says so, with another try', async () => {
    const { wrapper } = await open({ kind: 'origin', suffix: '' }, { state: 'complete', needs_press: false, driver: null, printer: { name: 'Walnut' } })
    expect(wrapper.find('[data-tid="new-printer-nameless"]').text()).toContain("doesn't say which one it is")
    client.get.mockClear()
    hosted.route = { kind: 'origin', suffix: '8987' }
    await wrapper.find('[data-tid="new-printer-nameless-retry"]').trigger('click')
    await settled(wrapper)
    expect(wrapper.find('[data-tid="new-printer-nameless"]').exists()).toBe(false)
    wrapper.destroy()
  })

  it('at its own address, identity silent, in the middle of a set-up that names this printer: the key has its way', async () => {
    const { wrapper } = await open({ kind: 'origin', suffix: '' }, { state: 'in_progress', cursor: 'ready', driver: null, printer: { name: 'Mallow', display: 'Mallow · 8987' } })
    client.stopTarget.mockClear()
    setupStopForKey()!.stop()
    expect(client.stopTarget).toHaveBeenCalled()
    wrapper.destroy()
  })

  it('judges a page come back to only when the printer answered', async () => {
    listed.page = null
    const { wrapper } = await open({ kind: 'lan', origin: 'http://192.168.1.20', suffix: '8987' }, { state: 'in_progress', cursor: 'finish', driver: null, printer: { name: 'Mallow' } })
    const vm = wrapper.vm as any
    vm.started = true
    setupState.local.droveSetup = true
    setupState.state = done()
    await settled(wrapper)
    expect(stop(wrapper)).toBe(false)
    const back = async (answer: unknown) => {
      hosted.lan.get.mockImplementationOnce(async () => answer as never)
      document.dispatchEvent(new Event('visibilitychange'))
      await settled(wrapper)
      await settled(wrapper)
    }
    await back(null)
    expect(stop(wrapper)).toBe(false)
    await back(done())
    expect(stop(wrapper)).toBe(true)
    wrapper.destroy()
  })

  // After a sleep the network can take longer to come back than the page.
  it('come back to before its network is: asks until the printer answers, then judges; not once the page is hidden or left', async () => {
    const { wrapper } = await open({ kind: 'lan', origin: 'http://192.168.1.20', suffix: '8987' }, { state: 'in_progress', cursor: 'finish', driver: null, printer: { name: 'Mallow' } })
    ;(wrapper.vm as any).started = true
    setupState.local.droveSetup = true
    setupState.state = done()
    await settled(wrapper)
    vi.useFakeTimers()
    const seen = vi.spyOn(document, 'visibilityState', 'get')
    const show = async (how: DocumentVisibilityState) => {
      seen.mockReturnValue(how)
      document.dispatchEvent(new Event('visibilitychange'))
      await vi.advanceTimersByTimeAsync(0)
    }
    try {
      hosted.lan.get.mockImplementation(async () => null)
      await show('visible')
      await vi.advanceTimersByTimeAsync(9000)
      expect(stop(wrapper)).toBe(false)
      await show('hidden')
      hosted.lan.get.mockClear()
      await vi.advanceTimersByTimeAsync(9000)
      expect(hosted.lan.get).not.toHaveBeenCalled()

      await show('visible')
      hosted.lan.get.mockImplementation(async () => done())
      await vi.advanceTimersByTimeAsync(5000)
      expect(stop(wrapper)).toBe(true)

      hosted.lan.get.mockImplementation(async () => null)
      await show('visible')
      wrapper.destroy()
      hosted.lan.get.mockClear()
      await vi.advanceTimersByTimeAsync(9000)
      expect(hosted.lan.get).not.toHaveBeenCalled()
    } finally {
      seen.mockRestore()
      vi.useRealTimers()
      hosted.lan.get.mockImplementation(async () => null)
    }
  })

  it('that the list can open: the page replaces itself with that one', async () => {
    listed.page = '/mallow-8987'
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ result: { suffix: '8987' } }))))
    hosted.lan.get.mockImplementation(async () => done())
    const { wrapper, replace } = await open({ kind: 'lan', origin: 'http://192.168.1.20', suffix: '8987' })
    await vi.waitFor(() => { expect(replace).toHaveBeenCalledWith('/mallow-8987') })
    hosted.lan.get.mockImplementation(async () => null)
    vi.unstubAllGlobals()
    expect(wrapper.find('[data-tid="new-printer-walk"]').exists()).toBe(false)
    wrapper.destroy()
  })

  describe('and is asked once more who it is before the page moves', () => {
    const lan = { kind: 'lan', origin: 'http://192.168.1.20', suffix: '8987' }
    const says = (suffix: string) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ result: { suffix } }))))
    beforeEach(() => { listed.page = '/mallow-8987'; setupState.local.droveSetup = false })
    afterEach(() => { hosted.lan.get.mockImplementation(async () => null); vi.unstubAllGlobals() })

    it('the state came from the printer Control has open, and this one is not set up: the page stays', async () => {
      says('8987')
      const fresh = { state: 'new', driver: null, printer: { name: 'Mallow', display: 'Mallow · 8987' } }
      hosted.lan.get.mockImplementation(async () => { setupState.state = fresh as never; return fresh as never })
      const { wrapper, replace } = await open(lan)
      expect(replace).not.toHaveBeenCalled()
      expect(wrapper.find('[data-tid="new-printer-intro"]').exists()).toBe(true)
      expect(wrapper.find('[data-tid="new-printer-moving"]').exists()).toBe(false)
      wrapper.destroy()
    })

    it('another printer has the address now: the page stays and says so', async () => {
      says('367a')
      hosted.lan.get.mockImplementation(async () => done())
      const { wrapper, replace } = await open(lan)
      await vi.waitFor(() => { expect(wrapper.find('[data-tid="new-printer-other-there"]').exists()).toBe(true) })
      expect(replace).not.toHaveBeenCalled()
      wrapper.destroy()
    })

    it('a printer that is silent just now: the stop is drawn, and coming back does not move the page either', async () => {
      hosted.lan.get.mockImplementation(async () => done())
      vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
      const { wrapper, replace } = await open(lan)
      expect(replace).not.toHaveBeenCalled()
      says('8987')
      expect(stop(wrapper)).toBe(true)
      document.dispatchEvent(new Event('visibilitychange'))
      for (let i = 0; i < 5; i++) await settled(wrapper)
      expect(replace).not.toHaveBeenCalled()
      expect(stop(wrapper)).toBe(true)
      wrapper.destroy()
    })

    it('a page left meanwhile does not move', async () => {
      says('8987')
      let answer!: (state: unknown) => void
      hosted.lan.get.mockImplementation(() => new Promise<never>(resolve => { answer = resolve as never }))
      const { wrapper, replace } = await open(lan)
      wrapper.destroy()
      answer(done())
      await new Promise(resolve => setTimeout(resolve, 0))
      expect(replace).not.toHaveBeenCalled()
    })
  })

  it.each([
    ['cannot be opened', () => Promise.reject(new Error('Loading chunk failed')), 0],
    ['does not open in time', () => new Promise(() => {}), 5000]
  ])('whose page in the list %s: stays, with the stop', async (_, answer, ms) => {
    listed.page = '/mallow-8987'
    const push = vi.spyOn(VueRouter.prototype, 'replace').mockImplementation(answer as never)
    vi.useFakeTimers()
    try {
      vi.clearAllMocks()
      push.mockImplementation(answer as never)
      vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ result: { suffix: '8987' } }))))
      hosted.lan.get.mockImplementation(async () => done())
      hosted.route = { kind: 'lan', origin: 'http://192.168.1.20', suffix: '8987' }
      const wrapper = mountPage()
      await vi.advanceTimersByTimeAsync(0)
      setupState.state = done()
      await vi.advanceTimersByTimeAsync(ms)
      await vi.advanceTimersByTimeAsync(0)
      expect(push).toHaveBeenCalledTimes(1)
      expect(wrapper.find('[data-tid="new-printer-moving"]').exists()).toBe(false)
      expect(stop(wrapper)).toBe(true)
    } finally {
      push.mockRestore()
      vi.useRealTimers()
      vi.unstubAllGlobals()
      hosted.lan.get.mockImplementation(async () => null)
      resetSetupState()
    }
  })

  // The question before the move and the move itself have those few seconds together.
  describe('and does not answer the question before the move', () => {
    const says = () => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ result: { suffix: '8987' } }))))
    const silent = async (route: { kind: string }) => {
      vi.useFakeTimers()
      vi.clearAllMocks()
      resetSetupState()
      vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
      const get = route.kind === 'lan' ? hosted.lan.get : client.get
      get.mockImplementation(async () => null)
      hosted.route = route
      const wrapper = mountPage()
      await vi.advanceTimersByTimeAsync(0)
      let answer!: (state: unknown) => void
      get.mockImplementation(() => new Promise<never>(resolve => { answer = resolve as never }))
      setupState.state = done()
      await vi.advanceTimersByTimeAsync(4900)
      expect(wrapper.find('[data-tid="new-printer-moving"]').exists()).toBe(true)
      expect(stop(wrapper)).toBe(false)
      await vi.advanceTimersByTimeAsync(200)
      expect(wrapper.find('[data-tid="new-printer-moving"]').exists()).toBe(false)
      expect(stop(wrapper)).toBe(true)
      return { wrapper, get, answer: (state: unknown) => answer(state) }
    }
    afterEach(() => {
      vi.useRealTimers()
      vi.unstubAllGlobals()
      listed.moves.mockImplementation(async () => false)
      hosted.lan.get.mockImplementation(async () => null)
      client.get.mockImplementation(async () => null)
      resetSetupState()
    })

    it('on this network: draws the stop after them, and an answer after that moves nothing', async () => {
      listed.page = '/mallow-8987'
      const replace = vi.spyOn(VueRouter.prototype, 'replace').mockImplementation(async () => ({}) as never)
      try {
        const { wrapper, get, answer } = await silent({ kind: 'lan', origin: 'http://192.168.1.20', suffix: '8987' } as never)
        answer(null)
        get.mockImplementation(async () => done())
        for (let s = 0; s < 12; s++) {
          await vi.advanceTimersByTimeAsync(1000)
          expect([s, stop(wrapper)]).toEqual([s, true])
        }
        expect(replace).not.toHaveBeenCalled()
        says()
        await vi.advanceTimersByTimeAsync(12_000)
        expect(replace).not.toHaveBeenCalled()
        expect(stop(wrapper)).toBe(true)
        expect(link(wrapper).attributes('href')).toMatch(/\/mallow-8987$/)
      } finally {
        replace.mockRestore()
      }
    })

    it('at its own address: the same', async () => {
      const { wrapper, answer } = await silent({ kind: 'origin', suffix: '8987' } as never)
      expect(listed.moves).not.toHaveBeenCalled()
      answer(done())
      await vi.advanceTimersByTimeAsync(12_000)
      expect(listed.moves).not.toHaveBeenCalled()
      expect(stop(wrapper)).toBe(true)
      expect(link(wrapper).exists()).toBe(true)
    })
  })

  // Once the stop is drawn somebody may be aiming at it: from then on only the person opens the printer's page.
  describe('whose stop is drawn', () => {
    const lan = { kind: 'lan', origin: 'http://192.168.1.20', suffix: '8987' }
    const START = '/printers/new/8987'
    let arrive!: () => void
    let router: VueRouter
    beforeEach(async () => {
      vi.useFakeTimers()
      vi.clearAllMocks()
      resetSetupState()
      vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ result: { suffix: '8987' } }))))
      hosted.lan.get.mockImplementation(async () => setupState.state as never)
      hosted.route = lan
      const file = new Promise(resolve => { arrive = () => resolve({ render: (h: (tag: string) => unknown) => h('div') }) })
      router = new VueRouter({ mode: 'abstract', routes: [{ path: '/printers/new/:id' }, { path: '/mallow-8987', component: () => file as never }] })
      await router.push(START)
    })
    afterEach(() => {
      vi.useRealTimers()
      vi.unstubAllGlobals()
      hosted.lan.get.mockImplementation(async () => null)
      resetSetupState()
    })

    it('as its page took too long: when that arrives nothing moves, the stop stands still, and the button opens the page', async () => {
      listed.page = '/mallow-8987'
      const wrapper = mountPage({ id: '8987' }, router)
      await vi.advanceTimersByTimeAsync(0)
      setupState.state = done()
      await vi.advanceTimersByTimeAsync(4900)
      expect(stop(wrapper)).toBe(false)
      await vi.advanceTimersByTimeAsync(1100)
      expect(stop(wrapper)).toBe(true)
      const drawn = wrapper.find('[data-tid="setup-estop"]').element
      arrive()
      await vi.advanceTimersByTimeAsync(12_000)
      expect(router.currentRoute.path).toBe(START)
      expect(wrapper.find('[data-tid="setup-estop"]').element).toBe(drawn)

      expect(link(wrapper).attributes('href')).toMatch(/\/mallow-8987$/)
      await link(wrapper).trigger('click')
      await vi.advanceTimersByTimeAsync(0)
      expect(router.currentRoute.path).toBe('/mallow-8987')
    })

    it('and "Open" was pressed while the page is still on its way: that press opens it', async () => {
      listed.page = '/mallow-8987'
      const wrapper = mountPage({ id: '8987' }, router)
      await vi.advanceTimersByTimeAsync(0)
      setupState.state = done()
      await vi.advanceTimersByTimeAsync(5100)
      await link(wrapper).trigger('click')
      await vi.advanceTimersByTimeAsync(1000)
      expect(router.currentRoute.path).toBe(START)
      arrive()
      await vi.advanceTimersByTimeAsync(0)
      expect(router.currentRoute.path).toBe('/mallow-8987')
    })

    it('as its software had said that it has no phone set-up: does not move when it says that it is set up', async () => {
      listed.page = '/mallow-8987'
      arrive()
      const wrapper = mountPage({ id: '8987' }, router)
      await vi.advanceTimersByTimeAsync(0)
      setupState.unavailable = true
      await vi.advanceTimersByTimeAsync(0)
      expect(stop(wrapper)).toBe(true)
      setupState.unavailable = false
      setupState.state = done()
      await vi.advanceTimersByTimeAsync(12_000)
      expect(router.currentRoute.path).toBe(START)
      expect(stop(wrapper)).toBe(true)
    })

    it('as its page asks who signs in: does not go there either, however late that page arrives', async () => {
      listed.page = '/mallow-8987'
      const file = new Promise(resolve => { arrive = () => resolve({ render: (h: (tag: string) => unknown) => h('div') }) })
      router = new VueRouter({ mode: 'abstract', routes: [{ path: '/printers/new/:id' }, { path: '/mallow-8987', beforeEnter: (_to, _from, next) => next('/login') }, { path: '/login', component: () => file as never }] })
      await router.push(START)
      const wrapper = mountPage({ id: '8987' }, router)
      await vi.advanceTimersByTimeAsync(0)
      setupState.state = done()
      await vi.advanceTimersByTimeAsync(100)
      expect(stop(wrapper)).toBe(true)
      arrive()
      await vi.advanceTimersByTimeAsync(12_000)
      expect(router.currentRoute.path).toBe(START)
      expect(stop(wrapper)).toBe(true)
    })

    it('as the list did not know it yet: when it does nothing moves, and the button then opens its page', async () => {
      const known = Vue.observable({ page: null as string | null })
      const was = Object.getOwnPropertyDescriptor(listed, 'page')!
      Object.defineProperty(listed, 'page', { configurable: true, get: () => known.page, set: page => { known.page = page } })
      try {
        arrive()
        const wrapper = mountPage({ id: '8987' }, router)
        await vi.advanceTimersByTimeAsync(0)
        setupState.state = done()
        await vi.advanceTimersByTimeAsync(0)
        expect(stop(wrapper)).toBe(true)
        known.page = '/mallow-8987'
        await vi.advanceTimersByTimeAsync(12_000)
        expect(router.currentRoute.path).toBe(START)
        expect(stop(wrapper)).toBe(true)
        expect(link(wrapper).attributes('href')).toMatch(/\/mallow-8987$/)
      } finally {
        Object.defineProperty(listed, 'page', was)
      }
    })
  })

  it('at its own address, where the next answer names another printer: does not move, and says so', async () => {
    client.get.mockImplementationOnce(async () => null).mockImplementationOnce(async () => {
      setupState.state = { ...done('Walnut · 367a') as object } as never
      return setupState.state as never
    })
    const { wrapper } = await open({ kind: 'origin', suffix: '8987' })
    expect(listed.moves).not.toHaveBeenCalled()
    expect(wrapper.find('[data-tid="new-printer-mismatch"]').text()).toMatch(/8987.*367A/)
    expect(stop(wrapper)).toBe(false)
  })

  it('that nothing here can open: stays, with the stop', async () => {
    const { wrapper, replace } = await open({ kind: 'lan', origin: 'http://192.168.1.20', suffix: '8987' })
    expect(replace).not.toHaveBeenCalled()
    expect(stop(wrapper)).toBe(true)
    wrapper.destroy()
  })
})

describe('a page whose software has no phone set-up', () => {
  it.each([
    ['its own address', { kind: 'origin', suffix: '8987' }, true],
    ['its own address, identity silent and nothing read to name it', { kind: 'origin', suffix: '' }, false]
  ])('%s: the stop only where the printer is known to be this one', async (_, route, drawn) => {
    vi.clearAllMocks()
    resetSetupState()
    hosted.route = route
    const wrapper = mountPage()
    await settled(wrapper)
    setupState.unavailable = true
    await settled(wrapper)
    expect(wrapper.find('[data-tid="setup-estop"]').exists()).toBe(drawn)
    hosted.route = null
    resetSetupState()
  })
})

describe('the start page left open on the local network', () => {
  afterEach(() => { vi.useRealTimers(); hosted.route = null; resetSetupState() })

  it.each([
    ['the printer\'s own address', { kind: 'origin', suffix: '8987' }, client.get],
    ['its address on the network', { kind: 'lan', origin: 'http://192.168.1.20', suffix: '8987' }, hosted.lan.get]
  ])('%s: reads every few seconds until Start, and not after it is left', async (_, route, get) => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    resetSetupState()
    hosted.route = route
    const wrapper = mountPage()
    await vi.advanceTimersByTimeAsync(0)
    get.mockClear()
    await vi.advanceTimersByTimeAsync(11000)
    expect(get.mock.calls.length).toBeGreaterThanOrEqual(2)

    get.mockClear()
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(0)
    // Nothing answered: read once more, and no further.
    expect(get).toHaveBeenCalledTimes(2)

    wrapper.destroy()
    get.mockClear()
    await vi.advanceTimersByTimeAsync(11000)
    expect(get).not.toHaveBeenCalled()
  })
})

describe('while the printer in set-up calibrates', () => {
  const busy = () => ({ state: 'in_progress', cursor: 'ready', driver: null, op: { kind: 'ready_item', item: 'self_test' }, printer: { name: 'Mallow' } }) as never
  const open = async (route: unknown) => {
    vi.clearAllMocks()
    resetSetupState()
    hosted.route = route
    const wrapper = mountPage()
    await settled(wrapper)
    setupState.state = busy()
    await settled(wrapper)
    return wrapper
  }
  afterEach(() => { listed.page = null; hosted.route = null; resetSetupState() })

  it.each([
    ['at the printer\'s own address', { kind: 'origin', suffix: '8987' }, true],
    ['with no way to its page', { kind: 'lan', origin: 'http://192.168.1.20', suffix: '8987' }, false]
  ])('%s: the line, and the way to its page only where there is one', async (_, route, way) => {
    const wrapper = await open(route)
    expect(wrapper.find('[data-tid="setup-moving"]').text()).toContain('The printer may move and heat up now.')
    expect(wrapper.find('[data-tid="setup-moving"]').text()).toContain('or switch it off at the power.')
    expect(wrapper.find('[data-tid="setup-moving-open"]').exists()).toBe(way)
    expect(wrapper.find('[data-tid="setup-estop"]').exists()).toBe(false)
  })

  it('a page that did not open when it was pressed is offered no more', async () => {
    const wrapper = await open({ kind: 'lan', origin: 'http://192.168.1.20', suffix: '8987' })
    listed.page = '/mallow-8987'
    hosted.route = { kind: 'lan', origin: 'http://192.168.1.21', suffix: '8987' }
    await (wrapper.vm as any).look()
    setupState.state = busy()
    await settled(wrapper)
    vi.spyOn(wrapper.vm.$router, 'push').mockRejectedValue(new Error('Loading chunk failed'))
    await wrapper.find('[data-tid="setup-moving-open"]').trigger('click')
    await settled(wrapper)
    expect(wrapper.find('[data-tid="setup-moving"]').exists()).toBe(true)
    expect(wrapper.find('[data-tid="setup-moving-open"]').exists()).toBe(false)
  })
})

// One state for the whole tab: a set-up before this one leaves its last, and the printer Control has open sends its news there.
describe('a state that is another printer\'s', () => {
  const boxwood = (patch: object) => ({ driver: null, op: null, printer: { name: 'Boxwood', display: 'Boxwood · 367A', hostname: 'Muon-boxwood-367a' }, ...patch }) as never
  const WAYS = [
    ['over Bluetooth, which reads none before Start', { kind: 'bluetooth', printer: null }],
    ['on this network', { kind: 'lan', origin: 'http://192.168.1.20', suffix: '8987' }]
  ] as const
  beforeEach(() => { vi.clearAllMocks(); resetSetupState() })
  afterEach(() => { hosted.route = null; resetSetupState() })

  it.each(WAYS)('%s: does not say that this one may move, and does not name its stop', async (_, route) => {
    hosted.route = route
    setupState.state = boxwood({ state: 'in_progress', cursor: 'ready' })
    const wrapper = mountPage()
    await settled(wrapper)
    expect(wrapper.find('[data-tid="setup-moving"]').exists()).toBe(false)
    expect(wrapper.findComponent({ name: 'SetupStop' }).props('name')).toBe('8987')

    setupState.state = { ...boxwood({ state: 'in_progress', cursor: 'ready' }) as object, printer: { name: 'Mallow', display: 'Mallow · 8987' } } as never
    await settled(wrapper)
    expect(wrapper.find('[data-tid="setup-moving"]').exists()).toBe(true)
    expect(wrapper.findComponent({ name: 'SetupStop' }).props('name')).toBe('Mallow')
  })

  // Its own address said that it is this printer, and the address passed on since.
  it('read at the page\'s own address: says who is there, gives the stop no way, asks again, and is over when this one answers', async () => {
    hosted.route = { kind: 'origin', suffix: '8987' }
    const wrapper = mountPage()
    await settled(wrapper)
    client.stopTarget.mockClear()
    client.get.mockClear()
    setupState.state = boxwood({ state: 'complete', needs_press: false })
    await settled(wrapper)
    expect(wrapper.find('[data-tid="new-printer-mismatch"]').text()).toMatch(/8987.*367A/)
    expect(wrapper.find('[data-tid="new-printer-start"]').exists()).toBe(false)
    expect(wrapper.find('[data-tid="setup-estop"]').exists()).toBe(false)
    setupStopForKey()!.stop()
    expect(client.stopTarget).not.toHaveBeenCalled()
    expect(stopState.why).toBe('unsent')
    expect(client.get).toHaveBeenCalled()

    setupState.state = { state: 'new', driver: null, printer: { name: 'Mallow', display: 'Mallow · 8987' } } as never
    await settled(wrapper)
    expect(wrapper.find('[data-tid="new-printer-mismatch"]').exists()).toBe(false)
    setupStopForKey()!.stop()
    expect(client.stopTarget).toHaveBeenCalled()
  })

  it('and the address does not answer at once: it is asked until it does', async () => {
    hosted.route = { kind: 'origin', suffix: '8987' }
    const wrapper = mountPage()
    await settled(wrapper)
    ;(wrapper.vm as any).started = true
    vi.useFakeTimers()
    try {
      setupState.state = boxwood({ state: 'in_progress', cursor: 'network' })
      await vi.advanceTimersByTimeAsync(0)
      client.get.mockClear()
      client.get.mockImplementation(async () => {
        setupState.state = { state: 'in_progress', cursor: 'network', driver: null, printer: { name: 'Mallow', display: 'Mallow · 8987' } } as never
        return setupState.state as never
      })
      await vi.advanceTimersByTimeAsync(5000)
      expect(client.get).toHaveBeenCalledTimes(1)
      expect((wrapper.vm as any).wayClient).toBe(client)

      // Left while it asks: nothing is asked any more.
      client.get.mockImplementation(async () => null)
      setupState.state = boxwood({ state: 'in_progress', cursor: 'network' })
      await vi.advanceTimersByTimeAsync(0)
      wrapper.destroy()
      client.get.mockClear()
      await vi.advanceTimersByTimeAsync(9000)
      expect(client.get).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('left from before this page: takes nothing from it, and the stop has its way at once', async () => {
    hosted.route = { kind: 'origin', suffix: '8987' }
    setupState.state = boxwood({ state: 'complete', needs_press: false })
    const wrapper = mountPage()
    await settled(wrapper)
    expect(wrapper.find('[data-tid="new-printer-mismatch"]').exists()).toBe(false)
    expect((wrapper.vm as any).wayClient).toBe(client)
  })

  it('while this one is reached on this network: its stop keeps its way', async () => {
    hosted.route = WAYS[1][1]
    const wrapper = mountPage()
    await settled(wrapper)
    setupState.state = boxwood({ state: 'complete', needs_press: false })
    await settled(wrapper)
    expect(wrapper.find('[data-tid="new-printer-mismatch"]').exists()).toBe(false)
    expect((wrapper.vm as any).wayClient).toBe(hosted.lan)
  })

  it('does not make this one set up already', async () => {
    hosted.route = WAYS[1][1]
    setupState.state = boxwood({ state: 'complete', needs_press: false })
    const wrapper = mountPage()
    await settled(wrapper)
    expect(wrapper.find('[data-tid="new-printer-walk"]').exists()).toBe(false)
    expect(wrapper.find('[data-tid="setup-estop"]').exists()).toBe(false)
  })
})

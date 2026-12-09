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
vi.mock('@/services/muon-setup/client', () => ({ setupClient: () => client }))

type Messages = Record<string, unknown>
const t = (key: string, params: Record<string, string> = {}): string => {
  const hit = key.split('.').reduce<unknown>((o, k) => (o as Messages | undefined)?.[k], en as Messages)
  return String(hit ?? key).replace(/\{(\w+)\}/g, (_, k) => params[k] ?? '')
}

Vue.use(VueRouter)

const mountPage = (props: Record<string, unknown> = { id: '8987' }) => mount(NewPrinter, {
  propsData: props,
  router: new VueRouter(),
  mocks: { $t: t },
  stubs: { SetupWifiSteps: { template: '<div data-tid="wifi-steps-stub" />' }, FrameIcon: true }
})

describe('the new-printer start page (frame 2.22f / 2.22j)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetSetupState()
    client.get.mockImplementation(async () => null)
    // No answer from a printer unless a test gives one.
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('shows the header, the three steps and the footer in the approved wording', () => {
    const text = mountPage().text()
    expect(text).toContain('NEW PRINTER')
    expect(text).toContain('Set up your M1')
    expect(text).toContain('About 5 minutes. Stay within about 10 m of the printer.')
    expect(text).toContain('M1 · serial …8987')
    for (const line of [
      'Join Wi-Fi', 'Pick the network and type its password',
      'Name it', "We'll suggest one. You can change it later",
      'Add to your account', 'Optional. Lets you print from anywhere and share it',
      'Anyone nearby can set up a new printer. You can lock it later in Settings.'
    ]) expect(text).toContain(line)
  })

  it('says Bluetooth when the browser has it, and the network when it has not', () => {
    vi.stubGlobal('navigator', { ...navigator, bluetooth: {} })
    let text = mountPage().text()
    expect(text).toContain('Connected over Bluetooth')
    expect(text).toContain('Found nearby, just now')
    vi.unstubAllGlobals()
    vi.stubGlobal('navigator', { userAgent: 'iPhone' })
    text = mountPage().text()
    expect(text).toContain('Connected on this network')
  })

  it('from=hotspot: row 1 reads Join the printer\'s hotspot with its name', () => {
    setupState.state = { hotspot: { ssid: 'Muon-8987' } } as never
    const wrapper = mountPage({ id: '8987', from: 'hotspot' })
    const row = wrapper.find('[data-tid="new-printer-step-wifi"]').text()
    expect(row).toContain("Join the printer's hotspot")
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

    it('a renamed printer is no mismatch: the display name is not read', async () => {
      vi.stubGlobal('fetch', identity({ result: { suffix: '8987', name: 'Lab 2024' } }))
      setupState.state = { printer: { display: 'Lab 2024' }, hotspot: { ssid: 'x' } } as never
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

  it('Start set-up starts the muon-setup client and shows the walkthrough', async () => {
    const wrapper = mountPage()
    await wrapper.find('[data-tid="new-printer-start"]').trigger('click')
    expect(client.start).toHaveBeenCalledTimes(1)
    expect(wrapper.find('[data-tid="wifi-steps-stub"]').exists()).toBe(true)
    expect(wrapper.find('[data-tid="new-printer-start"]').exists()).toBe(false)
    wrapper.destroy()
    expect(client.stop).toHaveBeenCalledTimes(1)
  })

  it('an already set-up printer shows the walkthrough (set-up done), not Start set-up', async () => {
    client.get.mockImplementation(async () => {
      setupState.state = { state: 'complete', printer: { name: 'Walnut' } } as never
      return setupState.state as never
    })
    const wrapper = mountPage()
    await new Promise(resolve => setTimeout(resolve, 0))
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[data-tid="new-printer-start"]').exists()).toBe(false)
    expect(wrapper.find('[data-tid="wifi-steps-stub"]').exists()).toBe(true)
  })

  it('the done slot is an Open <name> link to the printer', async () => {
    setupState.state = { state: 'complete', printer: { name: 'Walnut' } } as never
    const wrapper = mount(NewPrinter, {
      propsData: { id: '8987' },
      router: new VueRouter(),
      mocks: { $t: t },
      stubs: { SetupWifiSteps: { template: '<div><slot name="done" /></div>' }, FrameIcon: true }
    })
    await wrapper.vm.$nextTick()
    const open = wrapper.find('[data-tid="new-printer-open"]')
    expect(open.text()).toBe('Open Walnut')
    expect(open.attributes('href')).toMatch(/\/$/)
  })

  it('asks the walkthrough to press its own Start, so there is one Start', async () => {
    const wrapper = mount(NewPrinter, {
      propsData: { id: '8987' },
      router: new VueRouter(),
      mocks: { $t: t },
      stubs: { SetupWifiSteps: { props: { autoStart: Boolean }, template: '<div :data-auto="String(autoStart)" />' }, FrameIcon: true }
    })
    await wrapper.find('[data-tid="new-printer-start"]').trigger('click')
    expect(wrapper.find('[data-auto]').attributes('data-auto')).toBe('true')
  })
})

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

const mountPage = (props: Record<string, unknown> = { id: '4f2k' }) => mount(NewPrinter, {
  propsData: props,
  router: new VueRouter(),
  mocks: { $t: t },
  stubs: { SetupWifiSteps: { template: '<div data-tid="wifi-steps-stub" />' }, FrameIcon: true }
})

describe('the new-printer start page (frame 2.22f / 2.22j)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetSetupState()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('shows the header, the three steps and the footer in the approved wording', () => {
    const text = mountPage().text()
    expect(text).toContain('NEW PRINTER')
    expect(text).toContain('Set up your M1')
    expect(text).toContain('About 5 minutes. Stay within about 10 m of the printer.')
    expect(text).toContain('M1 · serial …4F2K')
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
    setupState.state = { hotspot: { ssid: 'Muon-4F2K' } } as never
    const wrapper = mountPage({ id: '4f2k', from: 'hotspot' })
    const row = wrapper.find('[data-tid="new-printer-step-wifi"]').text()
    expect(row).toContain("Join the printer's hotspot")
    expect(row).toContain('Muon-4F2K')
    expect(wrapper.text()).not.toContain('Pick the network')
  })

  it('treats the id case-insensitively (MuonOS sends it lowercased)', () => {
    expect(mountPage({ id: '4F2K' }).text()).toContain('4F2K')
    expect(mountPage({ id: '4f2k' }).text()).toContain('4F2K')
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
})

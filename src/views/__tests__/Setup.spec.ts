import { shallowMount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Setup from '../Setup.vue'
import { resetSetupState, setupState } from '@/services/muon-setup/state'

vi.mock('@/plugins/i18n', () => ({ loadLocaleMessagesAsync: async () => {} }))
vi.mock('@/services/muon-setup/client', () => ({
  setupClient: () => ({ start () {}, stop () {}, options: async () => ({ languages: [] }) })
}))

const Card = {
  props: ['title', 'sub'],
  template: '<div :data-title="title" :data-sub="sub"><slot /></div>'
}

const mount = () => shallowMount(Setup, {
  stubs: { SetupStepCard: Card, SetupStepList: true, SetupWifiSteps: true, VProgressCircular: true },
  mocks: { $t: (key: string) => key }
})

describe('the /setup page while the printer is preparing (KAN-1504)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    resetSetupState()
  })

  afterEach(() => {
    vi.useRealTimers()
    resetSetupState()
  })

  it('says "Preparing" with no stay-on-Wi-Fi hint and offers a way out after a while when pending', async () => {
    setupState.pendingSince = Date.now()
    setupState.undecidedSince = Date.now()
    const wrapper = mount()
    const card = () => wrapper.find('[data-tid="setup-connecting"]')
    expect(card().attributes('data-title')).toBe('app.muon.setup.connecting.preparing')
    expect(wrapper.find('[data-tid="setup-preparing-exit"]').exists()).toBe(false)
    await vi.advanceTimersByTimeAsync(11000)
    expect(card().attributes('data-sub') ?? '').toBe('')
    expect(wrapper.find('[data-tid="setup-preparing-exit"]').exists()).toBe(true)
    wrapper.destroy()
  })

  it('keeps the stay-on-Wi-Fi hint, and no preparing exit, when the printer is silent or unknown', async () => {
    const wrapper = mount()
    await vi.advanceTimersByTimeAsync(11000)
    const card = wrapper.find('[data-tid="setup-connecting"]')
    expect(card.attributes('data-title')).toBe('app.muon.setup.connecting.title')
    expect(card.attributes('data-sub')).toBe('app.muon.setup.connecting.stay_on_wifi')
    expect(wrapper.find('[data-tid="setup-preparing-exit"]').exists()).toBe(false)
    wrapper.destroy()
  })
})

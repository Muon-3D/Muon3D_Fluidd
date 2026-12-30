import { createLocalVue, shallowMount } from '@vue/test-utils'
import Vue from 'vue'
import VueRouter from 'vue-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SocketActions } from '@/api/socketActions'
import GeneralSettings from '../GeneralSettings.vue'
import SoftwareSettings from '../SoftwareSettings.vue'
import Settings from '@/views/Settings.vue'
import { legacyStarts } from '@/services/updates/legacy'
import { updateWatch, installStarted } from '@/services/updates/watch'

import { BOXWOOD_STAGED } from '@/services/updates/__tests__/fixtures/boxwood-staged'

vi.mock('@/services/updates/watch', () => ({
  updateWatch: { status: null, remembered: null }, currentOutcome: () => null, installStarted: vi.fn(), poll: vi.fn()
}))
vi.mock('@/services/dev-mode/state', () => ({ devModeState: {}, refreshDevMode: vi.fn() }))

afterEach(() => {
  legacyStarts.pending = []
  localStorage.clear()
  vi.clearAllMocks()
})

const commonStubs = {
  'v-text-field': true,
  'v-select': true,
  'v-combobox': true,
  'toggle-switch': true
}

function general (pro: boolean) {
  localStorage.setItem('muon3d.pro', pro ? '1' : '0')
  return shallowMount(GeneralSettings, {
    stubs: { ...commonStubs, 'seg-picker': true, 'm3-dialog': true, 'router-link': true, 'v-icon': true },
    mocks: {
      $t: (key: string) => key,
      $rules: { required: true },
      $globals: { APP_NAME: 'Control' },
      $store: { getters: { 'server/isMuonPrinter': false }, state: {}, dispatch: vi.fn() }
    },
    computed: {
      general: () => ({ instanceName: 'M1', printProgressCalculation: ['file'], printEtaCalculation: ['file'], sectionsToIgnorePendingConfigurationChanges: [] }),
      theme: () => ({ color: '#80d6d1', isDark: true }),
      settingsPath: () => '/settings',
      availableDateFormats: () => [],
      hasPowerDevices: () => false,
      powerDevicesList: () => []
    }
  })
}

interface InstallState {
  control: boolean;
  connected: boolean;
  target: string;
  component: string;
  version: string;
  printerState: string;
}

function softwareInstall (state: InstallState, confirm: () => Promise<boolean>, statusOver: Record<string, unknown> | null = null, ownRemembered = false, startAnswer: { status: number, data?: unknown } = { status: 404 }) {
  const status = () => statusOver ?? ({
    update_available: true,
    current_version: '1.0.0',
    target_version: state.version,
    requires_commit: false
  })
  const localVue = createLocalVue()
  localVue.use(VueRouter)
  const router = new VueRouter({ mode: 'abstract' })
  return shallowMount(SoftwareSettings, {
    localVue,
    router,
    stubs: { 'toggle-switch': true, 'router-link': true },
    mocks: {
      $confirm: confirm,
      // 404 = a printer without /update/install: Control falls back to the socket call.
      $httpClient: { post: vi.fn().mockResolvedValue(startAnswer) },
      $store: {
        dispatch: vi.fn(),
        getters: { 'version/hasUpdate': () => false },
        state: { version: { busy: false, version_info: {} }, config: { apiUrl: 'http://hazel.local' } }
      }
    },
    computed: {
      printerName: () => 'M1',
      status,
      ...(ownRemembered ? {} : { remembered: () => null }),
      enableNotifications: () => true,
      others: () => [],
      commandTarget: () => state.target,
      commandControlAvailable: () => state.control,
      noControlReason: () => 'Connect to a printer you can control first.',
      klippyConnected: () => state.connected,
      printerState: () => state.printerState,
      otaKey: () => state.component
    }
  })
}

describe('Settings in one layout', () => {
  it.each([false, true])('shows the same Settings sections when legacy Pro is %s', pro => {
    localStorage.setItem('muon3d.pro', pro ? '1' : '0')
    const localVue = createLocalVue()
    localVue.use(VueRouter)
    const router = new VueRouter({ mode: 'abstract', routes: [{ path: '/settings', name: 'Settings', component: Settings }] })
    router.push('/settings')
    const wrapper = shallowMount(Settings, {
      localVue,
      router,
      stubs: { 'router-link': true, 'router-view': true },
      mocks: {
        $store: {
          getters: { 'server/isMuonPrinter': true, 'server/componentSupport': () => false, 'config/getDisplayName': 'M1', 'webcams/getWebcams': [], 'config/getTempPresets': [], 'macros/getMacros': [], 'version/hasUpdate': () => false },
          state: { version: { version_info: {} } }
        }
      },
      computed: { isMobileViewport: () => false }
    })
    expect((wrapper.vm as any).sections.map((section: any) => section.id)).toEqual([
      'general', 'network', 'materials', 'macros', 'console', 'files',
      'toolhead', 'gcodePreview', 'developer', 'system'
    ])
    wrapper.destroy()
  })

  it.each([false, true])('shows General task controls when legacy Pro is %s', pro => {
    const wrapper = general(pro)
    expect(wrapper.text()).toContain('Saving the configuration')
    expect(wrapper.text()).toContain('Printing straight after upload')
    expect(wrapper.text()).toContain('Progress is measured by')
    expect(wrapper.text()).toContain('Changes not to list')
    expect(wrapper.findComponent({ name: 'TaskFold' }).exists()).toBe(false)
    expect(wrapper.text()).toContain('These settings')
    wrapper.destroy()
  })

  it.each([[false, true], [true, false]])('on a Muon printer, Other software is a locked row unless developer mode is on (dev mode %s)', async (dev, locked) => {
    const wrapper = shallowMount(SoftwareSettings, {
      stubs: { 'toggle-switch': true, 'router-link': true },
      mocks: { $store: { dispatch: vi.fn(), getters: {}, state: { version: { busy: false } } } },
      computed: {
        printerName: () => 'M1',
        isMuonPrinter: () => true,
        otherUpdateBlocked: () => '',
        devModeEnabled: () => dev,
        status: () => null,
        unavailableText: () => '',
        enableNotifications: () => true,
        others: () => [{ key: 'moonraker', title: 'moonraker', text: 'Up to date', update: true }]
      }
    })
    expect(wrapper.findComponent({ name: 'LockedRow' }).exists()).toBe(locked)
    expect(wrapper.findComponent({ name: 'TaskFold' }).exists()).toBe(!locked)
    wrapper.destroy()
  })

  it.each([false, true])('puts Other software in a closed task fold when legacy Pro is %s', async pro => {
    localStorage.setItem('muon3d.pro', pro ? '1' : '0')
    const wrapper = shallowMount(SoftwareSettings, {
      stubs: { 'toggle-switch': true, 'router-link': true },
      computed: {
        printerName: () => 'M1',
        isMuonPrinter: () => false,
        status: () => null,
        unavailableText: () => 'Asking the printer…',
        enableNotifications: () => true,
        others: () => [{ key: 'moonraker', title: 'moonraker', text: 'Up to date', update: false }]
      }
    })
    const fold = wrapper.findComponent({ name: 'TaskFold' })
    expect(fold.exists()).toBe(true)
    expect(fold.props('title')).toBe('Other software')
    expect(fold.props('value')).toBe(false)
    expect(fold.text()).toContain('moonraker')
    wrapper.destroy()
  })

  it.each([
    ['viewer', false, true, false],
    ['disconnected session', true, false, false],
    ['printing printer', true, true, true]
  ])('refuses an Other software update for a %s', async (_case, control, connected, printing) => {
    const update = vi.spyOn(SocketActions, 'machineUpdateClient').mockImplementation(() => undefined as any)
    const confirm = vi.fn().mockResolvedValue(true)
    const wrapper = shallowMount(SoftwareSettings, {
      stubs: { 'toggle-switch': true, 'router-link': true },
      mocks: { $confirm: confirm, $store: { dispatch: vi.fn(), state: { version: { busy: false } } } },
      computed: {
        printerName: () => 'M1',
        isMuonPrinter: () => false,
        status: () => null,
        unavailableText: () => '',
        others: () => [],
        enableNotifications: () => true,
        commandControlAvailable: () => control,
        noControlReason: () => 'Connect to a printer you can control first.',
        klippyConnected: () => connected,
        printerPrinting: () => printing,
        printerPaused: () => false,
        printerState: () => printing ? 'printing' : 'standby'
      }
    })
    await (wrapper.vm as any).updateOther('moonraker')
    expect(confirm).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
    wrapper.destroy()
  })

  it('confirms Other software updates and sends nothing when cancelled', async () => {
    const update = vi.spyOn(SocketActions, 'machineUpdateClient').mockImplementation(() => undefined as any)
    const confirm = vi.fn().mockResolvedValue(false)
    const dispatch = vi.fn()
    const wrapper = shallowMount(SoftwareSettings, {
      stubs: { 'toggle-switch': true, 'router-link': true },
      mocks: { $confirm: confirm, $store: { dispatch, state: { version: { busy: false } } } },
      computed: {
        printerName: () => 'M1',
        isMuonPrinter: () => false,
        status: () => null,
        unavailableText: () => '',
        others: () => [],
        enableNotifications: () => true,
        commandTarget: () => 'same',
        commandControlAvailable: () => true,
        noControlReason: () => 'Connect to a printer you can control first.',
        klippyConnected: () => true,
        printerPrinting: () => false,
        printerPaused: () => false,
        printerState: () => 'standby'
      }
    })
    await (wrapper.vm as any).updateOther('moonraker')
    expect(confirm).toHaveBeenCalledOnce()
    expect(update).not.toHaveBeenCalled()
    expect(dispatch).not.toHaveBeenCalled()
    wrapper.destroy()
  })

  it('rechecks access and printer state after confirming an Other software update', async () => {
    const state = Vue.observable({ control: true })
    const update = vi.spyOn(SocketActions, 'machineUpdateClient').mockImplementation(() => undefined as any)
    const confirm = vi.fn().mockImplementation(async () => {
      state.control = false
      await Vue.nextTick()
      return true
    })
    const dispatch = vi.fn()
    const wrapper = shallowMount(SoftwareSettings, {
      stubs: { 'toggle-switch': true, 'router-link': true },
      mocks: { $confirm: confirm, $store: { dispatch, state: { version: { busy: false } } } },
      computed: {
        printerName: () => 'M1',
        isMuonPrinter: () => false,
        status: () => null,
        unavailableText: () => '',
        others: () => [],
        enableNotifications: () => true,
        commandTarget: () => 'same',
        commandControlAvailable: () => state.control,
        noControlReason: () => 'Connect to a printer you can control first.',
        klippyConnected: () => true,
        printerPrinting: () => false,
        printerPaused: () => false,
        printerState: () => 'standby'
      }
    })
    await (wrapper.vm as any).updateOther('moonraker')
    expect(confirm).toHaveBeenCalledOnce()
    expect(update).not.toHaveBeenCalled()
    expect(dispatch).not.toHaveBeenCalled()
    wrapper.destroy()
  })

  it('ignores an older audit response when a different rollback arrives', async () => {
    const state = Vue.observable<InstallState>({ control: true, connected: true, target: 'printer-a', component: 'muonos', version: '2', printerState: 'standby' })
    const status = Vue.observable({ history: [{ version: '1', outcome: 'rolled_back', finished_at: null }] })
    const wrapper = softwareInstall(state, vi.fn(), status)
    const vm = wrapper.vm as any
    const audit = (version: string) => ({
      status: 200, data: { entries: [{ state: 'rolled_back', to_version: version, at: '2026-12-01T10:00:00Z' }] }
    })
    let resolveFirst!: (answer: ReturnType<typeof audit>) => void
    const getHistory = vi.fn()
      .mockReturnValueOnce(new Promise(resolve => { resolveFirst = resolve }))
      .mockResolvedValueOnce(audit('2'))
    vm.$httpClient.get = (url: string) => url.endsWith('/history') ? getHistory() : { status: 404 }
    await vi.waitFor(() => expect(getHistory).toHaveBeenCalledOnce())
    status.history[0].version = '2'
    await vi.waitFor(() => expect(vm.history[0]?.version).toBe('2'))
    resolveFirst(audit('1'))
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(vm.history[0]?.version).toBe('2')
    wrapper.destroy()
  })

  it('refuses a primary MuonOS install for a viewer', async () => {
    const update = vi.spyOn(SocketActions, 'machineUpdateClient').mockImplementation(() => undefined as any)
    const confirm = vi.fn().mockResolvedValue(true)
    const state = Vue.observable<InstallState>({ control: false, connected: true, target: 'printer-a|account-a', component: 'muonos', version: '2.0.0', printerState: 'standby' })
    const wrapper = softwareInstall(state, confirm)

    await (wrapper.vm as any).install()

    expect(confirm).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('Connect to a printer you can control first.')
    wrapper.destroy()
  })

  it.each([
    ['disconnect', (state: InstallState) => { state.connected = false }],
    ['control loss', (state: InstallState) => { state.control = false }],
    ['printer becoming busy', (state: InstallState) => { state.printerState = 'printing' }],
    ['printer switch', (state: InstallState) => { state.target = 'printer-b|account-a' }],
    ['account switch', (state: InstallState) => { state.target = 'printer-a|account-b' }],
    ['version change', (state: InstallState) => { state.version = '2.1.0' }],
    ['component change', (state: InstallState) => { state.component = 'other-ota' }]
  ])('rechecks a %s before sending a primary MuonOS install', async (_case, change) => {
    const update = vi.spyOn(SocketActions, 'machineUpdateClient').mockImplementation(() => undefined as any)
    const state = Vue.observable<InstallState>({ control: true, connected: true, target: 'printer-a|account-a', component: 'muonos', version: '2.0.0', printerState: 'standby' })
    const confirm = vi.fn().mockImplementation(async () => {
      change(state)
      await Vue.nextTick()
      return true
    })
    const wrapper = softwareInstall(state, confirm)

    await (wrapper.vm as any).install()

    expect(confirm).toHaveBeenCalledOnce()
    expect(update).not.toHaveBeenCalled()
    expect(wrapper.find('[data-tid="software-install-refusal"]').text()).toContain('Not sent.')
    wrapper.destroy()
  })

  it('sends one primary MuonOS install when confirmation state remains valid', async () => {
    const update = vi.spyOn(SocketActions, 'machineUpdateClient').mockImplementation(() => undefined as any)
    const state = Vue.observable<InstallState>({ control: true, connected: true, target: 'printer-a|account-a', component: 'muonos', version: '2.0.0', printerState: 'standby' })
    const wrapper = softwareInstall(state, vi.fn().mockResolvedValue(true))

    await (wrapper.vm as any).install()
    expect(update).toHaveBeenCalledOnce()
    expect(update).toHaveBeenCalledWith('muonos')
    expect(installStarted).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('has not confirmed')
    await (wrapper.vm as any).install()
    expect(update).toHaveBeenCalledOnce()
    expect((wrapper.vm as any).$httpClient.post).toHaveBeenCalledOnce()
    wrapper.destroy()
  })

  it('KAN-9228: starts through the printer own route and does not use the socket when it answers', async () => {
    const update = vi.spyOn(SocketActions, 'machineUpdateClient').mockImplementation(() => undefined as any)
    const state = Vue.observable<InstallState>({ control: true, connected: true, target: 'printer-a|account-a', component: 'muonos', version: '2.0.0', printerState: 'standby' })
    const wrapper = softwareInstall(state, vi.fn().mockResolvedValue(true), null, false, { status: 200 })
    await (wrapper.vm as any).install()
    expect((wrapper.vm as any).$httpClient.post).toHaveBeenCalledWith('/server/aux/update/install', {}, expect.any(Object))
    expect(update).not.toHaveBeenCalled()
    wrapper.destroy()
  })

  it('does not fall back on another printer if the selection changes during the request', async () => {
    const update = vi.spyOn(SocketActions, 'machineUpdateClient').mockImplementation(() => undefined as any)
    const state = Vue.observable<InstallState>({ control: true, connected: true, target: 'printer-a', component: 'muonos', version: '2.0.0', printerState: 'standby' })
    const wrapper = softwareInstall(state, vi.fn().mockResolvedValue(true))
    const vm = wrapper.vm as any
    vm.$httpClient.post.mockImplementationOnce(async () => {
      state.target = 'printer-b'
      return { status: 404 }
    })
    await vm.install()
    expect(vm.$httpClient.post).toHaveBeenCalledOnce()
    expect(update).not.toHaveBeenCalled()
    expect(installStarted).not.toHaveBeenCalled()
    wrapper.destroy()
  })

  it('KAN-9228: a knob request is not an install: shows the knob text and stays on the page', async () => {
    const update = vi.spyOn(SocketActions, 'machineUpdateClient').mockImplementation(() => undefined as any)
    const state = Vue.observable<InstallState>({ control: true, connected: true, target: 'printer-a|account-a', component: 'muonos', version: '2.0.0', printerState: 'standby' })
    const wrapper = softwareInstall(state, vi.fn().mockResolvedValue(true), null, false, { status: 200, data: { result: { consent_required: true, challenge_id: 'c1' } } })
    const push = vi.spyOn((wrapper.vm as any).$router, 'push')
    await (wrapper.vm as any).install()
    expect(update).not.toHaveBeenCalled()
    expect(push).not.toHaveBeenCalled()
    expect(wrapper.find('[data-tid="software-install-refusal"]').text()).toContain('Press the knob')
    expect((wrapper.vm as any).knob.id).toBe('c1')
    wrapper.destroy()
  })

  it('KAN-9228: after the press, "I pressed it" sends the challenge_id back and then goes to Updating', async () => {
    vi.spyOn(SocketActions, 'machineUpdateClient').mockImplementation(() => undefined as any)
    const state = Vue.observable<InstallState>({ control: true, connected: true, target: 'printer-a|account-a', component: 'muonos', version: '2.0.0', printerState: 'standby' })
    const wrapper = softwareInstall(state, vi.fn().mockResolvedValue(true), null, false, { status: 200, data: { result: { consent_required: true, challenge_id: 'c1' } } })
    const vm = wrapper.vm as any
    const push = vi.spyOn(vm.$router, 'push')
    await vm.install()
    vm.$httpClient.post.mockResolvedValue({ status: 200, data: { result: {} } })
    await vm.knobPressed()
    expect(vm.$httpClient.post).toHaveBeenLastCalledWith('/server/aux/update/install', { challenge_id: 'c1' }, expect.any(Object))
    expect(push).toHaveBeenCalledOnce()
    expect(vm.knob).toBeNull()
    wrapper.destroy()
  })

  async function knobWaiting (consent: Record<string, unknown> = { consent_required: true, challenge_id: 'c1' }) {
    vi.spyOn(SocketActions, 'machineUpdateClient').mockImplementation(() => undefined as any)
    const state = Vue.observable<InstallState>({ control: true, connected: true, target: 'printer-a|account-a', component: 'muonos', version: '2.0.0', printerState: 'standby' })
    const wrapper = softwareInstall(state, vi.fn().mockResolvedValue(true), null, false, { status: 200, data: { result: consent } })
    const vm = wrapper.vm as any
    await vm.install()
    return { wrapper, vm }
  }

  it('KAN-9228: "I pressed it" stays only for "not been accepted" (409) and a dropped connection', async () => {
    const { wrapper, vm } = await knobWaiting()
    vm.$httpClient.post.mockResolvedValue({ status: 409, data: { error: { message: 'Confirmation c1 has not been accepted at the printer yet.' } } })
    await vm.knobPressed()
    expect(vm.knob).not.toBeNull()
    vm.$httpClient.post.mockRejectedValue(new Error('offline'))
    await vm.knobPressed()
    expect(vm.knob).not.toBeNull()
    wrapper.destroy()
  })

  it.each([
    [403, 'Refused at the printer'],
    [404, 'Missing challenge'],
    [405, 'Unsupported confirmation'],
    [409, 'Refusing to start an update while the printer is printing'],
    [409, 'No such confirmation for an install; ask again.'],
    [429, 'Too many confirmations'],
    [503, 'Consent unavailable']
  ])('KAN-9228: a %i (%s) ends the knob prompt', async (status, message) => {
    const { wrapper, vm } = await knobWaiting()
    vm.$httpClient.post.mockResolvedValue({ status, data: { error: { message } } })
    await vm.knobPressed()
    expect(vm.knob).toBeNull()
    expect(SocketActions.machineUpdateClient).not.toHaveBeenCalled()
    expect(installStarted).not.toHaveBeenCalled()
    expect(wrapper.find('[data-tid="software-install-refusal"]').text()).toContain('Press Install again')
    wrapper.destroy()
  })

  it('KAN-9228: "I pressed it" sends once while a request is in flight', async () => {
    const { wrapper, vm } = await knobWaiting()
    let release: (v: unknown) => void = () => undefined
    vm.$httpClient.post.mockReset()
    vm.$httpClient.post.mockReturnValue(new Promise(resolve => { release = resolve }))
    const first = vm.knobPressed()
    await vm.knobPressed()
    expect(vm.$httpClient.post).toHaveBeenCalledOnce()
    expect(vm.knobBusy).toBe(true)
    release({ status: 200, data: {} })
    await first
    expect(vm.knobBusy).toBe(false)
    wrapper.destroy()
  })

  it('KAN-9228: the knob prompt drops at expires_at, and a clock far off falls back to 2 minutes', async () => {
    vi.useFakeTimers()
    try {
      const soon = await knobWaiting({ consent_required: true, challenge_id: 'c1', expires_at: Date.now() + 30_000 })
      expect(soon.vm.knob).not.toBeNull()
      vi.advanceTimersByTime(31_000)
      expect(soon.vm.knob).toBeNull()
      soon.wrapper.destroy()
      const skewed = await knobWaiting({ consent_required: true, challenge_id: 'c2', expires_at: Date.now() - 3_600_000 })
      vi.advanceTimersByTime(60_000)
      expect(skewed.vm.knob).not.toBeNull()
      vi.advanceTimersByTime(61_000)
      expect(skewed.vm.knob).toBeNull()
      skewed.wrapper.destroy()
    } finally {
      vi.useRealTimers()
    }
  })

  it('KAN-9228: a refused start says so and does not walk to the Updating page', async () => {
    const update = vi.spyOn(SocketActions, 'machineUpdateClient').mockImplementation(() => undefined as any)
    const state = Vue.observable<InstallState>({ control: true, connected: true, target: 'printer-a|account-a', component: 'muonos', version: '2.0.0', printerState: 'standby' })
    const wrapper = softwareInstall(state, vi.fn().mockResolvedValue(true), null, false, { status: 409, data: { error: { message: 'Not while printing' } } })
    await (wrapper.vm as any).install()
    expect(update).not.toHaveBeenCalled()
    expect(wrapper.find('[data-tid="software-install-refusal"]').text()).toContain('Not started. Not while printing')
    wrapper.destroy()
  })

  it('sends no install or commit call until Install is pressed and confirmed', async () => {
    const update = vi.spyOn(SocketActions, 'machineUpdateClient').mockImplementation(() => undefined as any)
    const state = Vue.observable<InstallState>({ control: true, connected: true, target: 'printer-a|account-a', component: 'muonos', version: '2.0.0', printerState: 'standby' })
    const confirm = vi.fn().mockResolvedValue(false)
    const wrapper = softwareInstall(state, confirm)
    // Mounted, polled, rendered: nothing sent.
    expect(update).not.toHaveBeenCalled()
    expect(installStarted).not.toHaveBeenCalled()
    // Pressed, then declined: nothing sent.
    await (wrapper.vm as any).install()
    expect(confirm).toHaveBeenCalledOnce()
    expect(update).not.toHaveBeenCalled()
    expect(installStarted).not.toHaveBeenCalled()
    wrapper.destroy()
  })

  it('refuses a one-tap install from a staged record that cannot prove the spare slot (empty slot fingerprint, KAN-1364)', async () => {
    const update = vi.spyOn(SocketActions, 'machineUpdateClient').mockImplementation(() => undefined as any)
    const state = Vue.observable<InstallState>({ control: true, connected: true, target: 'printer-a|account-a', component: 'muonos', version: BOXWOOD_STAGED.target_version as string, printerState: 'standby' })
    const confirm = vi.fn().mockResolvedValue(true)
    const wrapper = softwareInstall(state, confirm, BOXWOOD_STAGED as never)
    // KAN-14835: this older fixture must pass the build warning before the staging checks.
    await wrapper.find('[data-tid="software-try-anyway"]').trigger('click')

    await (wrapper.vm as any).install()

    expect(confirm).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain("Install it from the printer's screen.")
    wrapper.destroy()
  })

  it('offers the install once the staged record carries a slot fingerprint', async () => {
    const update = vi.spyOn(SocketActions, 'machineUpdateClient').mockImplementation(() => undefined as any)
    const state = Vue.observable<InstallState>({ control: true, connected: true, target: 'printer-a|account-a', component: 'muonos', version: BOXWOOD_STAGED.target_version as string, printerState: 'standby' })
    const proven = { ...BOXWOOD_STAGED, stage: { ...BOXWOOD_STAGED.stage, slot_fingerprint: { 'system-b': 'sha512-256:abc' } } }
    const wrapper = softwareInstall(state, vi.fn().mockResolvedValue(true), proven as never)
    // KAN-14835: this older fixture must pass the build warning before the staging checks.
    await wrapper.find('[data-tid="software-try-anyway"]').trigger('click')
    await (wrapper.vm as any).install()
    expect(update).toHaveBeenCalledOnce()
    wrapper.destroy()
  })

  it('shows the staged update as "Update ready to install", not "Checking the update"', async () => {
    const state = Vue.observable<InstallState>({ control: true, connected: true, target: 'printer-a|account-a', component: 'muonos', version: BOXWOOD_STAGED.target_version as string, printerState: 'standby' })
    const wrapper = softwareInstall(state, vi.fn(), BOXWOOD_STAGED as never)
    // KAN-14835: this older fixture must pass the build warning before the staging checks.
    await wrapper.find('[data-tid="software-try-anyway"]').trigger('click')
    expect((wrapper.vm as any).chip).toEqual({ text: 'Update ready to install', tone: 'warn' })
    wrapper.destroy()
  })

  it('does not let a stale remembered install block Install', async () => {
    const update = vi.spyOn(SocketActions, 'machineUpdateClient').mockImplementation(() => undefined as any)
    Object.assign(updateWatch, {
      answered: false,
      now: Date.now(),
      remembered: { jobId: 'j1', phase: 'installing', from: '1.0', to: '1.1', progress: 40, seenAt: Date.now() - 3 * 3_600_000, lostAt: null, budgetMs: 1_200_000 }
    })
    const state = Vue.observable<InstallState>({ control: true, connected: true, target: 'printer-a|account-a', component: 'muonos', version: '2.0.0', printerState: 'standby' })
    const wrapper = softwareInstall(state, vi.fn().mockResolvedValue(true), null, true)
    expect((wrapper.vm as any).active).toBe(false)
    await (wrapper.vm as any).install()
    expect(update).toHaveBeenCalledOnce()
    updateWatch.remembered = null
    wrapper.destroy()
  })
})

// KAN-14760: the running image determines whether the printer will refuse the install.
it('KAN-14760: only the affected running version replaces install and restart with recovery instructions', async () => {
  const state = Vue.observable<InstallState>({ control: true, connected: true, target: 'printer', component: 'muonos', version: '2', printerState: 'standby' })
  const current = '20261222154140-fcf0151'
  const status = Vue.observable({ current_version: current as string | null, target_version: '2', update_available: true, stage: { state: 'staged', version: '2', slot_fingerprint: { sha256: 'test' } } })
  const wrapper = softwareInstall(state, vi.fn(), status)
  const vm = wrapper.vm as any
  vm.autoInstall = true
  await wrapper.vm.$nextTick()
  expect(wrapper.text()).toContain('USB stick')
  // KAN-14835: a previously updated printer may accept the same update.
  expect(wrapper.text()).toContain('may')
  expect(wrapper.text()).toContain(current)
  expect(wrapper.text()).toContain('help')
  expect(vm.restartReady).toBe(false)
  expect(wrapper.find('[data-tid="software-restart"]').exists()).toBe(false)
  vm.autoInstall = false
  await wrapper.vm.$nextTick()
  expect(wrapper.find('[data-tid="software-install"]').exists()).toBe(false)
  expect(vm.canInstall).toBe(false)
  expect(vm.canAskInstall).toBe(false)
  await vm.install()
  expect(vm.$confirm).not.toHaveBeenCalled()
  const retry = wrapper.find('[data-tid="software-try-anyway"]')
  expect(retry.text()).toBe('Try anyway')
  await retry.trigger('click')
  expect(vm.canInstall).toBe(true)
  expect(wrapper.find('[data-tid="software-install"]').exists()).toBe(true)
  expect(vm.$httpClient.post).not.toHaveBeenCalled()
  state.target = 'other'
  await wrapper.vm.$nextTick()
  expect(vm.canInstall).toBe(false)
  for (const version of [null, '20261224', '20261224999999-abcdef0', '20261224012020-9eab958', '20261224123000-abcdef0', '20260230120000-abcdef0', '20261225123000-abcdef0']) {
    status.current_version = version
    status.target_version = current
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).not.toContain('USB stick')
    expect(vm.canInstall).toBe(true)
  }
  wrapper.destroy()
})

// The running version can arrive after the available update. An open confirmation must not outlive that answer.
it('KAN-14760: a late version closes the install question and removes contradictory update advice', async () => {
  const state = Vue.observable<InstallState>({ control: true, connected: true, target: 'printer', component: 'muonos', version: '2', printerState: 'standby' })
  const status = Vue.observable({ current_version: null as string | null, target_version: '2', update_available: true })
  const wrapper = softwareInstall(state, vi.fn(), status)
  const vm = wrapper.vm as any
  vm.autoInstall = false
  vm.openInstall()
  expect(vm.installDialog).toBe(true)
  status.current_version = '20261222154140-fcf0151'
  await wrapper.vm.$nextTick()
  expect(vm.installDialog).toBe(false)
  expect(vm.autoText).not.toContain('Install them here')
  expect(vm.chip.text).toContain('USB')
  wrapper.destroy()
})

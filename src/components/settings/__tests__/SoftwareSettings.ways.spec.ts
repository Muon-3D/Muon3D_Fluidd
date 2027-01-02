import { createLocalVue, shallowMount } from '@vue/test-utils'
import VueRouter from 'vue-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SocketActions } from '@/api/socketActions'
import SoftwareSettings from '../SoftwareSettings.vue'
import { MANAGED_API_URL, WT_API_URL } from '@/services/muon-cloud/origin'
import { updateWatch } from '@/services/updates/watch'

vi.mock('@/services/updates/watch', async importOriginal => ({ ...(await importOriginal<typeof import('@/services/updates/watch')>()), poll: vi.fn() }))
vi.mock('@/services/dev-mode/state', () => ({ devModeState: {}, refreshDevMode: vi.fn() }))

afterEach(() => {
  vi.clearAllMocks()
  vi.useRealTimers()
  updateWatch.problem = null
  updateWatch.status = null
})

const OLD = ['/muon-link/update/status', '/muon-link/update/install', '/muon-link/update/presence']
const NEW = [...OLD, '/muon-link/update/history', '/muon-link/update/auto_install', '/muon-link/update/check']
const WT_TODAY = { status: 403, data: { error: 'forbidden', message: 'not served here' } }
const NO_ROUTE = { status: 404, data: { error: 'not_found' } }

/** The printer's answers by path; any path it does not have gets `missing`. */
function mount (apiUrl: string, paths: string[], missing: { status: number, data?: unknown }) {
  const answer = (url: string, body?: unknown) => {
    if (!paths.includes(url)) return missing
    if (url.endsWith('/auto_install')) return { status: 200, data: { enabled: true } }
    if (url.endsWith('/presence')) return { status: 200, data: { required: false } }
    if (url.endsWith('/history')) return { status: 200, data: { entries: [] } }
    return { status: 200, data: { result: { ok: true, body } } }
  }
  const localVue = createLocalVue()
  localVue.use(VueRouter)
  const http = { get: vi.fn(async (url: string) => answer(url)), post: vi.fn(async (url: string, body?: unknown) => answer(url, body)) }
  const wrapper = shallowMount(SoftwareSettings, {
    localVue,
    router: new VueRouter({ mode: 'abstract' }),
    stubs: { 'toggle-switch': true, 'router-link': true },
    mocks: {
      $httpClient: http,
      $confirm: vi.fn(),
      $store: {
        getters: { 'config/getDisplayName': 'Hazel', 'protection/isLocked': false },
        state: { version: { busy: false, version_info: {} }, config: { apiUrl, uiSettings: { general: { enableVersionNotifications: true } } } }
      }
    },
    computed: { auditKey: () => 'k', others: () => [], printerName: () => 'Hazel', otaKey: () => 'muonos', commandTarget: () => 't' }
  })
  return { wrapper, http }
}

const flush = async () => { for (let i = 0; i < 6; i++) await Promise.resolve() }
const tid = (w: ReturnType<typeof mount>['wrapper'], id: string) => w.find(`[data-tid="${id}"]`)

describe.each([['Bluetooth or Muon3D', MANAGED_API_URL, NO_ROUTE], ['WebTransport', WT_API_URL, WT_TODAY]] as const)('Updates over %s (KAN-13070)', (_name, apiUrl, missing) => {
  it('Check now on a newer printer posts the check and does not use the socket', async () => {
    vi.useFakeTimers()
    const socket = vi.spyOn(SocketActions, 'machineUpdateRefresh').mockImplementation(() => undefined as any)
    const { wrapper, http } = mount(apiUrl, NEW, missing)
    const done = (wrapper.vm as any).check()
    await vi.advanceTimersByTimeAsync(3100)
    await done
    expect(http.post).toHaveBeenCalledWith('/muon-link/update/check', undefined, expect.any(Object))
    expect(socket).not.toHaveBeenCalled()
    expect(tid(wrapper, 'software-check-note').exists()).toBe(false)
    wrapper.destroy()
  })

  it('Check now on an older printer says it needs a newer version, and stops asking', async () => {
    const socket = vi.spyOn(SocketActions, 'machineUpdateRefresh').mockImplementation(() => undefined as any)
    const { wrapper } = mount(apiUrl, OLD, missing)
    await (wrapper.vm as any).check()
    await flush()
    expect(tid(wrapper, 'software-check-note').text()).toBe('Check now needs a newer version on Hazel.')
    expect((wrapper.vm as any).checking).toBe(false)
    expect(socket).not.toHaveBeenCalled()
    wrapper.destroy()
  })

  it('an older printer\'s automatic updates and history say what is missing, in place of a blank', async () => {
    const { wrapper } = mount(apiUrl, OLD, missing)
    await (wrapper.vm as any).loadPolicy()
    await (wrapper.vm as any).loadPrinterHistory('k')
    await flush()
    expect(tid(wrapper, 'software-auto-unavailable').text()).toBe('Automatic updates need a newer version on Hazel.')
    // Presence is on every printer today: its row stands on its own.
    expect(tid(wrapper, 'software-presence').exists()).toBe(true)
    expect(tid(wrapper, 'software-presence-unavailable').exists()).toBe(false)
    expect(tid(wrapper, 'software-policy-unknown').exists()).toBe(false)
    expect(tid(wrapper, 'software-history-note').text()).toBe('The full update history needs a newer version on Hazel.')
    wrapper.destroy()
  })

  it('with neither setting offered, each says its own line, once', async () => {
    const { wrapper } = mount(apiUrl, [], missing)
    await (wrapper.vm as any).loadPolicy()
    await flush()
    expect(tid(wrapper, 'software-auto-unavailable').text()).toBe('Automatic updates need a newer version on Hazel.')
    expect(tid(wrapper, 'software-presence-unavailable').text()).toMatch(/^The press-the-knob setting (needs a newer version on Hazel\.|can't be changed over this connection)/)
    expect(wrapper.findAll('[data-tid="software-auto-unavailable"]').length).toBe(1)
    expect(wrapper.findAll('[data-tid="software-presence-unavailable"]').length).toBe(1)
    expect(tid(wrapper, 'software-policy-unknown').exists()).toBe(false)
    wrapper.destroy()
  })

  it('a newer printer shows the setting and the history from its muon-link routes', async () => {
    const { wrapper, http } = mount(apiUrl, NEW, missing)
    await (wrapper.vm as any).loadPolicy()
    await flush()
    expect((wrapper.vm as any).autoInstall).toBe(true)
    expect((wrapper.vm as any).presence === false || apiUrl === WT_API_URL).toBe(true)
    expect(http.get).toHaveBeenCalledWith('/muon-link/update/auto_install', expect.any(Object))
    wrapper.destroy()
  })

  it('install where the version has no route says so in one line and starts nothing', async () => {
    const { wrapper } = mount(apiUrl, ['/muon-link/update/status'], missing)
    const result = await (wrapper.vm as any).updates.post('/server/aux/update/install', {})
    expect(result.notOffered.line).toBe('Installing from here needs a newer version on Hazel.')
    wrapper.destroy()
  })

  it('no status yet says why, never an endless "Asking the printer"', async () => {
    const { wrapper } = mount(apiUrl, [], missing)
    expect(tid(wrapper, 'software-unavailable').text()).toBe('Asking the printer…')
    updateWatch.problem = { kind: 'not-offered', line: 'Update details need a newer version on Hazel.' }
    await flush()
    expect(tid(wrapper, 'software-unavailable').text()).toBe('Update details need a newer version on Hazel.')
    updateWatch.problem = { kind: 'refused' }
    await flush()
    expect(tid(wrapper, 'software-unavailable').text()).toBe("Hazel didn't let this connection see its updates. Ask its owner.")
    updateWatch.problem = { kind: 'no-answer' }
    await flush()
    expect(tid(wrapper, 'software-unavailable').text()).toBe("Hazel isn't answering. Muon3D Print keeps trying.")
    wrapper.destroy()
  })
})

describe('Updates on the printer\'s own address', () => {
  it('Check now is the socket call as before, and sends no request', async () => {
    vi.useFakeTimers()
    const socket = vi.spyOn(SocketActions, 'machineUpdateRefresh').mockImplementation(() => undefined as any)
    const { wrapper, http } = mount('http://hazel.local', [], NO_ROUTE)
    const done = (wrapper.vm as any).check()
    await vi.advanceTimersByTimeAsync(3100)
    await done
    expect(socket).toHaveBeenCalledWith('muonos')
    expect(http.post).not.toHaveBeenCalled()
    wrapper.destroy()
  })
  it('asks the printer\'s own /server/aux paths', async () => {
    const { wrapper, http } = mount('http://hazel.local', ['/server/aux/update/auto_install', '/server/aux/update/presence'], NO_ROUTE)
    await flush()
    http.get.mockClear()
    await (wrapper.vm as any).loadPolicy()
    expect(http.get.mock.calls.map(c => c[0]).sort()).toEqual(['/server/aux/update/auto_install', '/server/aux/update/presence'])
    wrapper.destroy()
  })
  it('a refused knob setting does not say only the printer\'s screen can change it: its owner can', async () => {
    const { wrapper, http } = mount('http://hazel.local', ['/server/aux/update/auto_install', '/server/aux/update/presence'], NO_ROUTE)
    await flush()
    http.post.mockResolvedValue({ status: 403, data: {} })
    await (wrapper.vm as any).setFlag('presence', true)
    const note = (wrapper.vm as any).policyNote as string
    expect(note).toBe("The printer didn't take that change from this connection. Its owner can change it, or it can be changed at the printer's screen.")
    expect(note).not.toMatch(/only lets its own screen/)
    wrapper.destroy()
  })
})

describe('Restart now to update, and how hot the printer is (KAN-13065)', () => {
  /** The press, on a staged update with the given heater, answered "Not now". */
  async function press (extruder: Record<string, unknown>) {
    const { wrapper } = mount(MANAGED_API_URL, NEW, NO_ROUTE)
    const vm = wrapper.vm as any
    const heaters = typeof extruder.temperature === 'number' ? [extruder] : []
    vm.$store.getters['printer/getHeaters'] = heaters
    vm.$store.state.printer = { printer: { heaters: { available_heaters: ['extruder'] }, extruder } }
    Object.defineProperty(vm, 'restartReady', { get: () => true })
    Object.defineProperty(vm, 'restartWhy', { get: () => vm.hot ? 'Wait until the heaters have cooled.' : '' })
    await vm.restartToUpdate()
    return { vm, asked: vm.$confirm.mock.calls.map((c: unknown[]) => String(c[0])) }
  }

  it('not read: says so and asks once, never as if it were cold', async () => {
    const { asked } = await press({})
    expect(asked).toHaveLength(1)
    expect(asked[0]).toContain("Muon3D Print can't read its temperature right now. The printer may still be hot. Restart anyway?")
  })

  it('known hot stays refused, with no question', async () => {
    const { vm, asked } = await press({ temperature: 200, target: 0 })
    expect(asked).toEqual([])
    expect(vm.restartWhy).toBe('Wait until the heaters have cooled.')
  })

  it('known cool is asked as before', async () => {
    const { asked } = await press({ temperature: 24, target: 0 })
    expect(asked).toHaveLength(1)
    expect(asked[0]).not.toContain('may still be hot')
  })
})

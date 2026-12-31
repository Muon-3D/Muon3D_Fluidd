import { afterEach, describe, expect, it, vi } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import Console from '../Console.vue'
import { SocketActions } from '@/api/socketActions'
import { cloudState } from '@/services/muon-cloud/state'
import { printerTransportBinding } from '@/services/managed-session/httpTransportBinding'
import { takeAsked } from '@/services/system/restart'

// The real module pulls in the app's UI library, which would replace these tests' own stand-in.
vi.mock('@/services/dev-mode/state', () => ({ knowDevMode: vi.fn(), showsErrorDetail: () => false }))
vi.mock('@/api/socketActions', () => ({ SocketActions: { printerGcodeScript: vi.fn(), printerEmergencyStop: vi.fn() } }))
vi.mock('@/services/printer-pages', () => ({ activeSlug: () => 'hazel-1234' }))
vi.mock('@/services/muon-cloud/state', async () => {
  const Vue = (await import('vue')).default
  return { cloudState: Vue.observable({ ready: true, account: null, activePrinterId: null, printers: [], activePrinterId2: null }) }
})

interface Opts { ready?: boolean, connected?: boolean, state?: string, homed?: string, apiUrl?: string, socket?: boolean, connecting?: boolean, klippy?: string }

function show (o: Opts = {}) {
  const { ready = true, connected = true, state = 'ready', homed = 'xyz', apiUrl = 'http://hazel.local', socket = true, connecting = false, klippy = 'Ready' } = o
  return shallowMount(Console, {
    mocks: {
      $store: {
        state: { printer: { printer: { configfile: {}, toolhead: { homed_axes: homed } } }, console: { console: [], commandHistory: [] }, config: { apiUrl, uiSettings: { general: {} } } },
        getters: {
          'socket/getConnectionState': socket,
          'socket/getConnectingState': connecting,
          'socket/getApiConnected': true,
          'auth/getAuthenticated': true,
          'printer/getKlippyReady': ready,
          'printer/getKlippyConnected': connected,
          'printer/getPrinterState': state,
          'printer/getKlippyState': klippy,
          'console/getAllKnownCommands': {},
          'console/getConsoleEntries': [],
          'macros/getMacros': []
        },
        dispatch: vi.fn()
      },
      $vuetify: { breakpoint: { mdAndDown: false } },
      $confirm: vi.fn().mockResolvedValue(true)
    },
    stubs: { 'router-link': true, 'dynamic-scroller': { template: '<div />', methods: { scrollToBottom () {} } } }
  })
}

const chip = (w: ReturnType<typeof show>, name: string) => w.find(`[data-tid="console-quick-${name}"]`).element as HTMLButtonElement

afterEach(() => {
  vi.clearAllMocks()
  cloudState.ready = true
  cloudState.account = null
  cloudState.activePrinterId = null
  cloudState.printers = []
  printerTransportBinding.remote = false
})

describe('Console quick commands', () => {
  it('shows Reconnecting instead of Offline while reopening the websocket', () => {
    const w = show({ socket: false, connecting: true })
    expect((w.vm as Console).klippyLabel).toBe('Reconnecting…')
    expect((w.vm as Console).klippyTone).toBe('warn')
    w.destroy()
  })

  it('keeps Offline when a disconnected socket is not being reopened', () => {
    const w = show({ socket: false })
    expect((w.vm as Console).klippyLabel).toBe('Offline')
    expect((w.vm as Console).klippyTone).toBe('off')
    w.destroy()
  })

  it('are not drawn while the account is still loading, then appear for the account', async () => {
    cloudState.ready = false
    const w = show()
    expect(w.find('[data-tid="console-quick-G28"]').exists()).toBe(false)
    cloudState.ready = true
    await w.vm.$nextTick()
    expect(w.find('[data-tid="console-quick-G28"]').exists()).toBe(true)
  })

  it('are all live on an idle, homed, ready printer', () => {
    const w = show()
    for (const c of ['G28', 'M105', 'BED_MESH_CALIBRATE', 'QUERY_PROBE', 'STATUS']) expect(chip(w, c).disabled, c).toBe(false)
  })

  it('leave every chip but the restart off when Klipper is connected but not ready', () => {
    const w = show({ ready: false })
    for (const c of ['G28', 'M105', 'BED_MESH_CALIBRATE', 'QUERY_PROBE', 'STATUS']) expect(chip(w, c).disabled, c).toBe(true)
  })

  it('leave the moving chips off while the printer is busy', () => {
    const w = show({ state: 'printing' })
    expect(chip(w, 'G28').disabled).toBe(true)
    expect(chip(w, 'BED_MESH_CALIBRATE').disabled).toBe(true)
    expect(chip(w, 'M105').disabled).toBe(false)
  })

  it('KAN-15204: keep the restart chip live during a print, and lead to the System page\'s question', async () => {
    const w = show({ state: 'printing' })
    const currentRoute = { path: '/' }
    const push = vi.fn(async (path: string) => { currentRoute.path = path })
    Object.defineProperty(w.vm, '$router', { value: { push, currentRoute } })
    expect(chip(w, 'FIRMWARE_RESTART').disabled).toBe(false)
    await w.find('[data-tid="console-quick-FIRMWARE_RESTART"]').trigger('click')
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(push).toHaveBeenCalledWith('/hazel-1234/system')
    expect(takeAsked(slug => slug === 'hazel-1234')).toBe('boards')
    expect(w.vm.$confirm).not.toHaveBeenCalled()
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    w.destroy()
  })

  it('leave the mesh chip off until every axis is homed', () => {
    const w = show({ homed: 'xy' })
    expect(chip(w, 'BED_MESH_CALIBRATE').disabled).toBe(true)
    expect(chip(w, 'BED_MESH_CALIBRATE').title).toBe('Home the printer first')
    expect(chip(w, 'G28').disabled).toBe(false)
  })

  it('are all off for a viewer who cannot control the printer', () => {
    printerTransportBinding.remote = true
    const w = show({ apiUrl: 'https://muon3d.example/api' })
    for (const c of ['G28', 'M105', 'BED_MESH_CALIBRATE', 'QUERY_PROBE', 'STATUS']) expect(chip(w, c).disabled, c).toBe(true)
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
  })
})

describe('Console quick commands after Klipper shuts down (KAN-2040)', () => {
  it.each(['Shutdown', 'Error'])('%s, with a stale printing state: the restart and STATUS chips go, the rest stay off', klippy => {
    const w = show({ ready: false, state: 'printing', klippy })
    for (const c of ['FIRMWARE_RESTART', 'STATUS']) expect(chip(w, c).disabled, c).toBe(false)
    for (const c of ['G28', 'M105', 'BED_MESH_CALIBRATE', 'QUERY_PROBE']) expect(chip(w, c).disabled, c).toBe(true)
    expect(chip(w, 'M105').title).toBe('Klipper has stopped. Restart it first')
    w.destroy()
  })

  it('are all off for a viewer, with the reason that they cannot control it', () => {
    printerTransportBinding.remote = true
    const w = show({ ready: false, state: 'printing', klippy: 'Shutdown', apiUrl: 'https://muon3d.example/api' })
    for (const c of ['FIRMWARE_RESTART', 'STATUS', 'G28']) expect(chip(w, c).disabled, c).toBe(true)
    expect(chip(w, 'STATUS').title).toBe('You can only send when you can control this printer')
    w.destroy()
  })
})

it('shows the command list heater readings as unknown when absent', () => {
  const w = show()
  expect(w.text()).toContain('— Unknown')
  w.destroy()
})

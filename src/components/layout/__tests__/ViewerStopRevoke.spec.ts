import { afterEach, describe, expect, it, vi } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import Vue from 'vue'
import { refreshStopAccess, stopAccess } from '@/services/recovery/viewer-stop'
import CommandBar from '../CommandBar.vue'
import M1Screen from '@/components/m1/M1Screen.vue'
import { SocketActions } from '@/api/socketActions'
import { cloudState } from '@/services/muon-cloud/state'
import { printerTransportBinding } from '@/services/managed-session/httpTransportBinding'
import type { BridgeHost } from '@/services/panel-embed/bridge'

let bridgeHost: BridgeHost | null = null

vi.mock('@/api/socketActions', () => ({ SocketActions: { printerEmergencyStop: vi.fn() } }))
vi.mock('@/services/printer-pages', () => ({ activeSlug: () => 'hazel-1234', isForeignSlug: () => false, knownPrinters: () => [], printerHomePath: () => '/hazel-1234' }))
vi.mock('@/services/muon-cloud/state', () => ({ cloudState: { activePrinterId: null, printers: [], account: null } }))
vi.mock('@/services/muon-cloud/directory', () => ({ savedName: () => 'Hazel' }))
vi.mock('@/services/slicer-bridge/slicerUrl', () => ({ slicerPresence: { state: 'absent' } }))
vi.mock('@/services/panel-embed/bundle', () => ({
  PANEL_URL: '/panel/',
  loadPanelBundle: vi.fn().mockResolvedValue({ state: 'yes', html: '<p>screen</p>' })
}))
vi.mock('@/services/panel-embed/bridge', () => ({
  PanelBridge: class {
    greeted = true
    constructor (...args: [HTMLIFrameElement, BridgeHost]) { bridgeHost = args[1] }
    dispose () { /* noop */ }
    setPolling () { /* noop */ }
    syncPanel () { return Promise.resolve() }
    notify () { /* noop */ }
    panelNotify () { /* noop */ }
    turn () { /* noop */ }
  }
}))

afterEach(async () => {
  vi.clearAllMocks()
  bridgeHost = null
  cloudState.account = null
  cloudState.activePrinterId = null
  cloudState.printers = []
  printerTransportBinding.remote = false
  await refreshStopAccess(false, false)
})

describe('KAN-9781 viewer stop revocation while confirmation is open', () => {
  it('re-reads live viewer stop permission and refuses Stop for both command bar and embedded screen', async () => {
    const previousHttp = Vue.$httpClient
    let allowedOnPrinter = true
    const get = vi.fn().mockImplementation(async () => ({
      data: { current_path: 'local', viewer_estop_local: allowedOnPrinter }
    }))
    Vue.$httpClient = { get } as unknown as typeof Vue.$httpClient

    try {
      // 1. Command bar: grant viewer stop, open Stop confirmation, revoke on printer, then confirm.
      await refreshStopAccess(true, true, 'hazel')
      expect(stopAccess.viewer).toBe(true)
      expect(stopAccess.allowed).toBe(true)

      const bar = shallowMount(CommandBar, {
        computed: { isMobileViewport: () => false, sectionContext: () => ({ foreign: false, camera: null }) },
        mocks: {
          $store: {
            state: {
              printer: { printer: { configfile: { settings: {} } } },
              config: { apiUrl: 'http://hazel.local', uiSettings: { general: { enableKeyboardShortcuts: true, confirmOnEstop: true }, spoolman: { autoSpoolSelectionDialog: false } } },
              history: { jobs: [] }
            },
            getters: {
              'socket/getConnectionState': true,
              'socket/getApiConnected': true,
              'auth/getAuthenticated': true,
              'printer/getKlippyReady': true,
              'printer/getKlippyConnected': true,
              'printer/getKlippyState': 'Ready',
              'printer/getPrinterState': 'ready',
              'config/getDisplayName': 'Hazel',
              'config/getTempPresets': [],
              'files/getRootFiles': () => [],
              'macros/getVisibleMacros': [],
              'spoolman/getAvailable': false
            },
            dispatch: vi.fn(),
            commit: vi.fn()
          },
          $route: { params: { printer: 'hazel-1234' }, fullPath: '/hazel-1234', meta: {} },
          $vuetify: { breakpoint: { mdAndDown: false } },
          $confirm: vi.fn().mockImplementation(async () => {
            allowedOnPrinter = false
            return true
          })
        },
        stubs: { 'v-dialog': { props: ['value'], template: '<div v-if="value"><slot /></div>' } }
      })

      const barVm = bar.vm as CommandBar
      const estop = barVm.commands.find(item => item.id === 'estop')!
      expect(estop).toBeDefined()
      await estop.run()
      expect(bar.vm.$confirm).toHaveBeenCalledTimes(1)
      expect(SocketActions.printerEmergencyStop).not.toHaveBeenCalled()
      expect(barVm.commandRefusal).toBe('Not sent. The printer state changed. Try again.')
      expect(stopAccess.allowed).toBe(false)
      bar.destroy()

      // 2. Embedded screen: grant viewer stop, revoke on printer before confirmation completes, then send RPC.
      allowedOnPrinter = true
      await refreshStopAccess(true, true, 'hazel')
      expect(stopAccess.viewer).toBe(true)
      expect(stopAccess.allowed).toBe(true)

      const emit = vi.fn().mockResolvedValue('ok')
      const screen = shallowMount(M1Screen, {
        mocks: {
          $store: {
            state: {
              config: { apiUrl: 'http://hazel.local', hostConfig: { hosted: false } },
              socket: { connectionId: 1, open: true, stalled: false },
              printer: { printer: { webhooks: { state: 'ready' } } }
            },
            getters: {
              'auth/getAuthenticated': true,
              'socket/getConnectionState': true,
              'socket/getApiConnected': true,
              'printer/getKlippyReady': true,
              'printer/getKlippyConnected': true,
              'printer/getPrinterState': 'ready',
              'config/getDisplayName': 'Hazel'
            },
            subscribeAction: vi.fn(() => vi.fn())
          },
          $socket: { emit }
        }
      })

      await new Promise(resolve => setTimeout(resolve, 0))
      await screen.vm.$nextTick()
      expect(bridgeHost).not.toBeNull()

      allowedOnPrinter = false
      await expect(bridgeHost!.rpc('printer.emergency_stop')).rejects.toThrow('Emergency stop is unavailable on this connection.')
      expect(emit).not.toHaveBeenCalled()
      expect((screen.vm as M1Screen).refusedLast).toBe(true)
      expect((screen.vm as M1Screen).refusedText).toBe('Emergency stop is unavailable on this connection.')
      expect(stopAccess.allowed).toBe(false)
      screen.destroy()
    } finally {
      Vue.$httpClient = previousHttp
    }
  })
})

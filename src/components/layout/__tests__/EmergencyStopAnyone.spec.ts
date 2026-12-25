import { afterEach, describe, expect, it, vi } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import Vue from 'vue'
import M1Screen from '@/components/m1/M1Screen.vue'
import { cloudState } from '@/services/muon-cloud/state'
import type { BridgeHost } from '@/services/panel-embed/bridge'
import { SocketActions } from '@/api/socketActions'
import { useStopRoutes } from '@/services/control/emergency-stop'

const before = Vue.$socket
/** The app's own open connection, as at any press on a connected page. */
const openConnection = () => { Vue.$socket = { connection: { readyState: 1 } } as never }

// KAN-12440: anyone with access may emergency-stop from anywhere. Control no longer reads the
// printer's route or its nearby_estop setting, so nothing here may fetch network settings.

let bridgeHost: BridgeHost | null = null

vi.mock('@/api/socketActions', () => ({ SocketActions: { printerEmergencyStop: vi.fn().mockResolvedValue({ result: 'ok' }) } }))
vi.mock('@/services/printer-pages', () => ({ pageTarget: () => ({ target: null, lost: false }), activeSlug: () => 'hazel-1234', isForeignSlug: () => false, knownPrinters: () => [], printerHomePath: () => '/hazel-1234' }))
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

afterEach(() => {
  Vue.$socket = before
  vi.clearAllMocks()
  bridgeHost = null
  cloudState.activePrinterId = null
  cloudState.printers = []
})

const mountScreen = (emit: unknown) => shallowMount(M1Screen, {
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

describe('KAN-12440 embedded screen Emergency stop for anyone with access', () => {
  for (const role of ['viewer', 'operator', 'owner', 'support']) {
    for (const path of ['relay', 'direct_wan', 'ble', 'local']) {
      it(`sends it for a ${role} on ${path} (nearby_estop off) without reading network settings`, async () => {
        const previousHttp = Vue.$httpClient
        const get = vi.fn().mockResolvedValue({ data: { current_path: path, nearby_estop: false, viewer_estop_local: false } })
        Vue.$httpClient = { get } as unknown as typeof Vue.$httpClient
        cloudState.activePrinterId = 'hazel'
        cloudState.printers = [{ id: 'hazel', role }] as never
        const emit = vi.fn().mockResolvedValue('ok')
        openConnection()
        const screen = mountScreen(emit)
        try {
          await new Promise(resolve => setTimeout(resolve, 0))
          await screen.vm.$nextTick()
          expect(bridgeHost).not.toBeNull()
          // The one stop function sends it, not the bridge's own call (KAN-12607).
          await expect(bridgeHost!.rpc('printer.emergency_stop')).resolves.toEqual({ result: 'ok' })
          expect(SocketActions.printerEmergencyStop).toHaveBeenCalledOnce()
          expect(emit).not.toHaveBeenCalled()
          // The connection drops: the screen's stop goes another way instead of being refused.
          vi.mocked(SocketActions.printerEmergencyStop).mockResolvedValueOnce(undefined)
          const way = vi.fn().mockResolvedValue('stopped')
          useStopRoutes({ connected: () => ({ id: null }), pagePrinter: () => undefined, whoIsAt: async () => ({ who: 'this' }), ways: () => [{ send: way }] })
          screen.vm.$store.getters['socket/getConnectionState'] = false
          await expect(bridgeHost!.rpc('printer.emergency_stop')).resolves.toEqual({ result: 'ok' })
          expect(way).toHaveBeenCalledOnce()
          expect(get).not.toHaveBeenCalled()
        } finally {
          useStopRoutes(null)
          screen.destroy()
          Vue.$httpClient = previousHttp
        }
      })
    }
  }

  it('with no connection at all: sent, and not called confirmed', async () => {
    Vue.$socket = undefined as never
    const screen = mountScreen(vi.fn())
    try {
      await new Promise(resolve => setTimeout(resolve, 0))
      await screen.vm.$nextTick()
      await expect(bridgeHost!.rpc('printer.emergency_stop')).rejects.toThrow('The stop is not confirmed.')
      expect(SocketActions.printerEmergencyStop).toHaveBeenCalledOnce()
    } finally {
      screen.destroy()
    }
  })
})

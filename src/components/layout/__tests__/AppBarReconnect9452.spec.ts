import { afterEach, describe, expect, it, vi } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import AppBar from '../AppBar.vue'
import { actions } from '@/store/config/actions'
import { getters } from '@/store/config/getters'
import { mutations } from '@/store/config/mutations'
import { defaultState } from '@/store/config/state'
import { controlHomeV3 } from '@/services/flags'
import { ownEndpoint } from '@/util/own-endpoint'
import type { ConfigState } from '@/store/config/types'

vi.mock('@/plugins/vuetify', () => ({ default: { framework: { theme: { dark: true, currentTheme: {} } } } }))
vi.mock('@/api/socketActions', () => ({ SocketActions: {} }))
vi.mock('@/services/muon-cloud/state', () => ({ cloudState: { account: null, activePrinterId: null, printers: [] } }))
vi.mock('@/services/printer-pages', () => ({
  activeSlug: () => 'hazel-1234',
  isForeignSlug: () => false,
  knownPrinters: () => [],
  resolveSlug: () => null,
  printerPagesState: { notOpened: null }
}))

// KAN-9452: public/config.json's blacklist names control.muon3d.com. appInit dispatches `reset` before it loads
// that config again, so the reset must not blank it: with no blacklist the hosted origin passes for a printer's own,
// and AppBar draws the old header for a moment on every reconnect.
const HOST = 'control.muon3d.com'
const hostedConfig = () => ({
  endpoints: [] as string[],
  blacklist: ['fluidd.xyz', 'fluidd.net', 'app.muon3d.com', HOST],
  hosted: false,
  themePresets: []
})

function stubLocation () {
  vi.spyOn(window, 'location', 'get').mockReturnValue({
    origin: `https://${HOST}`, protocol: 'https:', host: HOST, hostname: HOST, href: `https://${HOST}/`, pathname: '/'
  } as unknown as Location)
}

/** The config store, as the app runs it, with the deploy's host config loaded and `reset` dispatched. */
async function afterReset () {
  const state: ConfigState = defaultState()
  const commit = (type: string, payload?: unknown) => (mutations as any)[type](state, payload)
  const dispatch = async (type: string, payload?: unknown): Promise<unknown> =>
    (actions as any)[type]({ state, commit, dispatch, rootState: {}, getters: {}, rootGetters: {} }, payload)
  await dispatch('initHost', { hostConfig: hostedConfig() })
  await dispatch('reset')
  return state
}

function bar (state: ConfigState, printerFrame: boolean) {
  return shallowMount(AppBar, {
    computed: {
      phone: () => false,
      printerFrame: () => printerFrame,
      sectionContext: () => ({ foreign: false }),
      authenticated: () => true,
      socketConnected: () => true,
      klippyReady: () => true,
      showUploadAndPrint: () => true,
      enableKeyboardShortcuts: () => true,
      topNavPowerToggle: () => null,
      inLayout: () => false,
      printerPrinting: () => false,
      printerPaused: () => false,
      uploadTooltip: () => '',
      gcodeAccept: () => '',
      places: () => [{ id: 'printers', name: 'Printers', to: '/', on: false }],
      placeName: () => 'Printers',
      onLibrary: () => false,
      onHome: () => false
    },
    mocks: {
      $store: { state: { config: state }, getters: { 'config/getHostConfig': getters.getHostConfig(state, {} as never, {} as never, {} as never) } },
      $route: { name: 'Overview', path: '/hazel-1234', params: { printer: 'hazel-1234' } },
      $globals: { HEADER_HEIGHT: 64, HEADER_HEIGHT_PHONE: 56 },
      $tc: (key: string) => key,
      $t: (key: string) => key,
      $vuetify: { breakpoint: { mdAndUp: true } }
    },
    stubs: {
      CloudSuiteSelector: { template: '<button data-tid="suite-selector" />' },
      'v-app-bar': { template: '<header><slot /></header>' },
      'v-tooltip': { template: '<div><slot name="activator" :on="{}" :attrs="{}" /></div>' }
    }
  })
}

describe('the hosted header across the store reset on a reconnect (KAN-9452)', () => {
  afterEach(() => { vi.restoreAllMocks() })

  it("keeps the deploy's host config through reset", async () => {
    const state = await afterReset()
    expect(state.hostConfig).toEqual(hostedConfig())
  })

  it('still sees the hosted origin as blacklisted, so Control home v3 stays on', async () => {
    stubLocation()
    const state = await afterReset()
    expect(ownEndpoint(state.hostConfig, window.location)).toBeNull()
    expect(controlHomeV3(state.hostConfig)).toBe(true)
  })

  for (const printerFrame of [true, false]) {
    it(`draws no old header after reset (${printerFrame ? 'on a printer' : 'no printer chosen'})`, async () => {
      stubLocation()
      const state = await afterReset()
      const w = bar(state, printerFrame)
      expect(w.find('[data-tid="suite-selector"]').exists()).toBe(true)
      expect(w.find('[data-tid="header-brand"]').exists()).toBe(false)
      expect(w.find('[data-tid="header-library"]').exists()).toBe(false)
      expect(w.find('[data-tid^="header-place-"]').exists()).toBe(false)
    })
  }
})

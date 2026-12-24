/**
 * @vitest-environment-options { "url": "https://app.muon3d.com/" }
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const boot = vi.hoisted(() => ({
  mount: vi.fn(),
  appInit: vi.fn(async () => ({ apiConfig: { socketUrl: '' } })),
  check: vi.fn(() => new Promise<void>(() => {})),
  start: vi.fn(async () => {}),
  initCloud: vi.fn(async () => null),
  onPrinterUnlinked: vi.fn(),
  forgetUnlinkedPrinter: vi.fn(),
  install: vi.fn(),
  accounts: false,
  navigate: vi.fn(async () => {}),
  retire: vi.fn()
}))
vi.mock('vue', () => ({
  default: class {
    static config = {}
    static directive () {}
    static component () {}
    static use () {}
    $mount = boot.mount
  }
}))
vi.mock('@/init', () => ({ appInit: boot.appInit }))
vi.mock('@/services/retired-storage', () => ({ retireProStorage: boot.retire }))
vi.mock('@/services/muon-cloud/api', () => ({ hasSession: () => false, startCloudSession: boot.start }))
vi.mock('@/services/muon-cloud/state', () => ({ reconcileStoredSession: vi.fn(), initCloud: boot.initCloud, onPrinterUnlinked: boot.onPrinterUnlinked }))
vi.mock('@/services/muon-cloud/centralLogin', () => ({ accountsUnanswered: () => false, checkCentralSession: boot.check, startCentralSignIn: boot.navigate, setPageBusyCheck: vi.fn(), captureCallbackEarly: vi.fn() }))
vi.mock('@/services/muon-cloud/accounts', () => ({ accountsSignInEnabled: () => boot.accounts }))
vi.mock('@/App.vue', () => ({ default: {} }))
vi.mock('@/router', () => ({ default: { onReady: vi.fn() } }))
vi.mock('@/store', () => ({ default: { commit: vi.fn() } }))
vi.mock('@/plugins/i18n', () => ({ default: {} }))
vi.mock('@/plugins/vuetify', () => ({ default: { framework: { icons: { values: {} } } } }))
vi.mock('@/registerComponentHooks', () => ({}))
vi.mock('@/setupConsola', () => ({}))
vi.mock('@/scss/global.scss', () => ({}))
vi.mock('vue-virtual-scroller/dist/vue-virtual-scroller.css', () => ({}))
vi.mock('vue-virtual-scroller', () => ({ default: {} }))
vi.mock('vue-meta', () => ({ default: {} }))
vi.mock('vue2-touch-events', () => ({ default: {} }))
vi.mock('vue-inline-svg', () => ({ InlineSvgPlugin: {} }))
vi.mock('@/plugins/httpClient', () => ({ HttpClientPlugin: {} }))
vi.mock('@/plugins/filters', () => ({ FiltersPlugin: {} }))
vi.mock('@/plugins/socketClient', () => ({ SocketPlugin: {} }))
vi.mock('@/plugins/colorSet', () => ({ ColorSetPlugin: {} }))
vi.mock('@/plugins/confirm', () => ({ ConfirmPlugin: {} }))
vi.mock('@/directives/blur', () => ({ default: {} }))
vi.mock('@/util/ui-style', () => ({ restoreUiStyle: () => 'glass' }))
vi.mock('@/util/glass-icons', () => ({ applyGlassIcons: vi.fn() }))
vi.mock('@/services/m1-3d/device-settings', () => ({ followMotionSetting: vi.fn() }))
vi.mock('@/services/startup/heard', () => ({ followStartup: vi.fn() }))
vi.mock('@/services/startup/first-paint/state', () => ({ startFirstPaint: vi.fn() }))
vi.mock('@/services/muon-cloud/activate', () => ({ forgetUnlinkedPrinter: boot.forgetUnlinkedPrinter, forgetManagedInstance: vi.fn(), activateCloudPrinter: vi.fn(), cancelActivation: vi.fn(), activateLocalPrinter: vi.fn() }))
vi.mock('@/services/muon-cloud/connect-in-place', () => ({ connectInPlace: vi.fn(), permissionLine: vi.fn(), openFailureLine: vi.fn() }))
vi.mock('@/services/control/after-open', () => ({ askAfterOpen: vi.fn(), askBeforeReconnect: vi.fn() }))
vi.mock('@/services/muon-cloud/direct-address', () => ({ answersPlain: vi.fn(), connectByAddress: vi.fn(), directFailure: vi.fn(), stillTheSamePrinter: vi.fn() }))
vi.mock('@/services/muon-cloud/local-session', () => ({ localSession: { instance: null, refused: null } }))
vi.mock('@/services/printer-pages', () => ({ preferSavedPrinterFor: vi.fn(), installPrinterPages: boot.install }))
vi.mock('@/services/startup/snapshot', () => ({ readSnapshot: vi.fn(), renderCachedState: vi.fn() }))
vi.mock('@/services/startup/idle', () => ({ afterFirstPaint: vi.fn(), fetchFirstPage: vi.fn(), fetchOnPointing: vi.fn(), prefetchRoutes: vi.fn(async () => {}) }))
vi.mock('@/views/Printers.vue', () => ({ default: {} }))
vi.mock('@/views/Overview.vue', () => ({ default: {} }))
vi.mock('@/services/foreign-printers/store', () => ({ readForeign: async () => [], readForeignOutcome: async () => ({ status: 'ok', records: [] }), DB_WRITE_TIMEOUT_MS: 10000 }))
vi.mock('@/services/foreign-printers/registry', () => ({ setForeignRecords: vi.fn(), mergeForeignRecords: vi.fn(), foreignRegistry: { loading: false } }))

beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
})

it('initializes and mounts the app while the silent check is unresolved, without navigating', async () => {
  await import('@/main')
  await vi.waitFor(() => expect(boot.mount).toHaveBeenCalledWith('#app'))
  expect(boot.appInit).toHaveBeenCalledOnce()
  expect(boot.onPrinterUnlinked).toHaveBeenCalledWith(boot.forgetUnlinkedPrinter)
  expect(boot.start).toHaveBeenCalledOnce()
  expect(boot.check).toHaveBeenCalledOnce()
  expect(boot.navigate).not.toHaveBeenCalled()
  expect(boot.initCloud).toHaveBeenCalledWith(boot.check.mock.results[0].value)
  expect(boot.retire).toHaveBeenCalledOnce()
})

it('starts the app only once this origin has said whether it holds a session', async () => {
  let known!: () => void
  boot.start.mockImplementationOnce(() => new Promise<void>(resolve => { known = resolve }))
  await import('@/main')
  await Promise.resolve()
  expect(boot.appInit).not.toHaveBeenCalled()
  known()
  await vi.waitFor(() => expect(boot.mount).toHaveBeenCalledWith('#app'))
})

it('asks once, from the first script, and the app takes the same answers (KAN-13770)', async () => {
  await import('@/start')
  await vi.waitFor(() => expect(boot.mount).toHaveBeenCalledWith('#app'))
  expect(boot.start).toHaveBeenCalledOnce()
  expect(boot.check).toHaveBeenCalledOnce()
  expect(boot.initCloud).toHaveBeenCalledOnce()
})

describe('through accounts', () => {
  beforeEach(() => { boot.accounts = true })
  afterEach(() => {
    boot.accounts = false
    vi.useRealTimers()
    window.history.replaceState(null, '', '/')
  })

  it('shows the list while accounts has not answered', async () => {
    await import('@/main')
    await vi.waitFor(() => expect(boot.mount).toHaveBeenCalledWith('#app'))
    expect(boot.navigate).not.toHaveBeenCalled()
  })

  it('opens the printer an address names only when accounts has answered', async () => {
    window.history.replaceState(null, '', '/boxwood-367a/jobs')
    let checked!: () => void
    boot.check.mockImplementationOnce(() => new Promise<void>(resolve => { checked = resolve }))
    await import('@/main')
    await vi.waitFor(() => expect(boot.appInit).toHaveBeenCalledOnce())
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(boot.install).not.toHaveBeenCalled()
    checked()
    await vi.waitFor(() => expect(boot.mount).toHaveBeenCalledWith('#app'))
    expect(boot.install).toHaveBeenCalledOnce()
  })

  it('opens it all the same when accounts says nothing for two seconds', async () => {
    window.history.replaceState(null, '', '/boxwood-367a')
    await import('@/main')
    await vi.waitFor(() => expect(boot.mount).toHaveBeenCalledWith('#app'), { timeout: 4000 })
    expect(boot.install).toHaveBeenCalledOnce()
  })
})

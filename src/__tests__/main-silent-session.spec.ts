/**
 * @vitest-environment-options { "url": "https://app.muon3d.com/" }
 */
import { beforeEach, expect, it, vi } from 'vitest'

const boot = vi.hoisted(() => ({
  mount: vi.fn(),
  appInit: vi.fn(async () => ({ apiConfig: { socketUrl: '' } })),
  check: vi.fn(() => new Promise<void>(() => {})),
  start: vi.fn(async () => {}),
  initCloud: vi.fn(async () => null),
  onPrinterUnlinked: vi.fn(),
  forgetUnlinkedPrinter: vi.fn(),
  install: vi.fn(),
  navigate: vi.fn(async () => {}),
  retire: vi.fn()
}))
vi.mock('vue', () => ({
  default: class {
    static config = {}
    static observable<T> (value: T) { return value }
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
vi.mock('@/App.vue', () => ({ default: {} }))
vi.mock('@/router', () => ({ default: { onReady: vi.fn() } }))
vi.mock('@/store', () => ({ default: { commit: vi.fn() } }))
vi.mock('@/plugins/i18n', () => ({ default: {} }))
vi.mock('@/plugins/vuetify', () => ({ default: { framework: { icons: { values: {} } } } }))
vi.mock('@/registerComponentHooks', () => ({}))
vi.mock('@/setupConsola', () => ({}))
vi.mock('@/scss/global.scss', () => ({}))
vi.mock('vue-meta', () => ({ default: {} }))
vi.mock('@/plugins/httpClient', () => ({ HttpClientPlugin: {} }))
vi.mock('@/plugins/filters', () => ({ FiltersPlugin: {} }))
vi.mock('@/plugins/socketClient', () => ({ SocketPlugin: {} }))
vi.mock('@/plugins/colorSet', () => ({ ColorSetPlugin: {} }))
vi.mock('@/plugins/confirm', () => ({ ConfirmPlugin: {} }))
vi.mock('@/directives/blur', () => ({ default: {} }))
vi.mock('@/util/ui-style', () => ({ restoreUiStyle: () => 'glass' }))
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

it('comes up at once at a printer\'s own address too, its emergency stop included (KAN-13799)', async () => {
  window.history.replaceState(null, '', '/boxwood-367a/jobs')
  await import('@/main')
  await vi.waitFor(() => expect(boot.mount).toHaveBeenCalledWith('#app'), { timeout: 1000 })
  expect(boot.install).toHaveBeenCalledOnce()
  window.history.replaceState(null, '', '/')
})

it('installs the stop guard before init and gives up explicitly if the host remains unknown', async () => {
  const startup = { pending: () => true, mount: vi.fn(() => true), giveUp: vi.fn() }
  window.muonStartup = startup
  boot.appInit.mockRejectedValueOnce(new Error('Host configuration unavailable'))
  try {
    await import('@/main')
    const { leavePageAfterStops } = await import('@/services/control/leave-page')
    expect(window.muonStartup.leave).toBe(leavePageAfterStops)
    await vi.waitFor(() => expect(startup.giveUp).toHaveBeenCalledOnce())
    expect(startup.mount).not.toHaveBeenCalled()
    expect(boot.mount).not.toHaveBeenCalled()
  } finally {
    delete window.muonStartup
  }
})

it('never mounts when the session arrives after the watchdog expired', async () => {
  let known!: () => void
  boot.start.mockImplementationOnce(() => new Promise<void>(resolve => { known = resolve }))
  let waiting = true
  window.muonStartup = { pending: () => waiting, mount: () => waiting, giveUp: vi.fn() }
  try {
    await import('@/main')
    waiting = false
    known()
    await boot.start.mock.results[0].value
    await vi.dynamicImportSettled()
    expect(boot.appInit).not.toHaveBeenCalled()
    expect(boot.mount).not.toHaveBeenCalled()
  } finally {
    delete window.muonStartup
  }
})

it('ignores an entry delivered after the deadline', async () => {
  window.muonStartup = { pending: () => false, mount: () => false, giveUp: vi.fn() }
  try {
    await import('@/start')
    await vi.dynamicImportSettled()
    expect(boot.start).not.toHaveBeenCalled()
    expect(boot.mount).not.toHaveBeenCalled()
  } finally {
    delete window.muonStartup
  }
})

it('reports main evaluation, session readiness and completed init before mount', async () => {
  const progress = vi.fn()
  const startup = { pending: () => true, progress, mount: vi.fn(() => true), giveUp: vi.fn() }
  window.muonStartup = startup
  try {
    await import('@/main')
    await vi.waitFor(() => expect(boot.mount).toHaveBeenCalledOnce())
    expect(progress).toHaveBeenCalledTimes(3)
    expect(progress.mock.invocationCallOrder[1]).toBeLessThan(boot.appInit.mock.invocationCallOrder[0])
    expect(progress.mock.invocationCallOrder[2]).toBeGreaterThan(boot.appInit.mock.invocationCallOrder[0])
    expect(progress.mock.invocationCallOrder[2]).toBeLessThan(startup.mount.mock.invocationCallOrder[0])
  } finally {
    delete window.muonStartup
  }
})

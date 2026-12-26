/**
 * @vitest-environment-options { "url": "https://app.muon3d.com/" }
 */
import { expect, it, vi } from 'vitest'

const boot = vi.hoisted(() => ({
  mount: vi.fn(),
  appInit: vi.fn(async () => ({ apiConfig: { socketUrl: '' } })),
  check: vi.fn(() => new Promise<void>(() => {})),
  start: vi.fn(async () => {}),
  initCloud: vi.fn(async () => null),
  onPrinterUnlinked: vi.fn(),
  forgetUnlinkedPrinter: vi.fn(),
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
vi.mock('@/services/printer-pages', () => ({ preferSavedPrinterFor: vi.fn(), installPrinterPages: vi.fn() }))
vi.mock('@/services/startup/snapshot', () => ({ readSnapshot: vi.fn(), renderCachedState: vi.fn() }))
vi.mock('@/services/startup/idle', () => ({ afterFirstPaint: vi.fn(), fetchFirstPage: vi.fn(), fetchOnPointing: vi.fn(), prefetchRoutes: vi.fn(async () => {}) }))
vi.mock('@/views/Printers.vue', () => ({ default: {} }))
vi.mock('@/views/Overview.vue', () => ({ default: {} }))
const savedRead = vi.hoisted(() => vi.fn().mockResolvedValueOnce(null).mockResolvedValue([]))
vi.mock('@/services/foreign-printers/store', () => ({
  readForeign: savedRead,
  // The loader asks for the outcome; null is a database that did not answer (slow), as before.
  readForeignOutcome: async (...args: unknown[]) => {
    const records = await savedRead(...args)
    return records ? { status: 'ok', records } : { status: 'slow' }
  },
  DB_WRITE_TIMEOUT_MS: 10000
}))
// The real loader, watched: what main.ts hands it (KAN-13416).
const loader = vi.hoisted(() => ({ startFirstRead: vi.fn(), loadForeignRecords: vi.fn() }))
vi.mock('@/services/foreign-printers/load', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/foreign-printers/load')>()
  loader.startFirstRead.mockImplementation(actual.startFirstRead)
  loader.loadForeignRecords.mockImplementation(actual.loadForeignRecords)
  return { ...actual, ...loader }
})
vi.mock('@/services/foreign-printers/registry', () => ({ setForeignRecords: vi.fn(), mergeForeignRecords: vi.fn(), foreignRegistry: { loading: false } }))

it('mounts the app while the browser-only printers database has not answered, and keeps reading it (KAN-9701)', async () => {
  await import('@/main')
  await vi.waitFor(() => expect(boot.mount).toHaveBeenCalledWith('#app'), { timeout: 5000 })
  expect(boot.appInit).toHaveBeenCalledOnce()
  expect(boot.onPrinterUnlinked).toHaveBeenCalledWith(boot.forgetUnlinkedPrinter)
  // KAN-9666: the cookie-mode question is asked before the start, and mounting never waits on more than it.
  expect(boot.start).toHaveBeenCalledOnce()
  expect(boot.navigate).not.toHaveBeenCalled()
  const { foreignRegistry, mergeForeignRecords } = await import('@/services/foreign-printers/registry')
  const { readForeign } = await import('@/services/foreign-printers/store')
  // Not read: loading (not empty), and the late read is merged in, not set over.
  await vi.waitFor(() => expect(mergeForeignRecords).toHaveBeenCalledWith([]))
  expect(readForeign).toHaveBeenCalledTimes(2)
  expect(foreignRegistry.loading).toBe(false)
  // The read started at the top of start-up is the loader's third argument, so its wait is not added to the mount.
  expect(loader.startFirstRead).toHaveBeenCalledOnce()
  expect(loader.loadForeignRecords).toHaveBeenCalledOnce()
  const handed = loader.loadForeignRecords.mock.calls[0][2]
  expect(handed).toBeInstanceOf(Promise)
  expect(await handed).toBe(await loader.startFirstRead.mock.results[0].value)
})

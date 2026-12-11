/**
 * @vitest-environment-options { "url": "https://app.muon3d.com/" }
 */
import { expect, it, vi } from 'vitest'

const boot = vi.hoisted(() => ({
  mount: vi.fn(),
  appInit: vi.fn(async () => ({ apiConfig: { socketUrl: '' } })),
  check: vi.fn(() => new Promise<void>(() => {})),
  initCloud: vi.fn(async () => null),
  navigate: vi.fn(async () => {}),
  retire: vi.fn(),
  afterEach: vi.fn(),
  abortSweep: vi.fn()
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
vi.mock('@/services/muon-cloud/state', () => ({ initCloud: boot.initCloud }))
vi.mock('@/services/muon-cloud/centralLogin', () => ({ shouldTrySilentSignIn: () => true, checkCentralSession: boot.check, startCentralSignIn: boot.navigate, setPageBusyCheck: vi.fn(), captureCallbackEarly: vi.fn() }))
vi.mock('@/App.vue', () => ({ default: {} }))
vi.mock('@/router', () => ({ default: { onReady: vi.fn(), afterEach: boot.afterEach } }))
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
vi.mock('@/services/muon-cloud/discovery', () => ({ abortSweep: boot.abortSweep }))
vi.mock('@/services/muon-cloud/activate', () => ({ forgetManagedInstance: vi.fn(), activateCloudPrinter: vi.fn(), activateLocalPrinter: vi.fn() }))
vi.mock('@/services/muon-cloud/connect-in-place', () => ({ connectInPlace: vi.fn(), permissionLine: vi.fn(), openFailureLine: vi.fn() }))
vi.mock('@/services/printer-pages', () => ({ preferSavedPrinterFor: vi.fn(), installPrinterPages: vi.fn() }))
vi.mock('@/services/startup/snapshot', () => ({ readSnapshot: vi.fn(), renderCachedState: vi.fn() }))
vi.mock('@/services/startup/idle', () => ({ NO_PREFETCH_PATHS: /setup/, afterFirstPaint: vi.fn(), prefetchRoutes: vi.fn() }))
vi.mock('@/views/Printers.vue', () => ({ default: {} }))
vi.mock('@/views/Overview.vue', () => ({ default: {} }))
const savedRead = vi.hoisted(() => vi.fn())
vi.mock('@/services/foreign-printers/store', () => ({
  readForeign: savedRead,
  // The loader asks for the outcome; null is a database that did not answer (slow), as before.
  readForeignOutcome: async (...args: unknown[]) => {
    const records = await savedRead(...args)
    return records ? { status: 'ok', records } : { status: 'slow' }
  },
  DB_WRITE_TIMEOUT_MS: 10000
}))
vi.mock('@/services/foreign-printers/registry', () => ({ setForeignRecords: vi.fn(), mergeForeignRecords: vi.fn(), foreignRegistry: { loading: false } }))

it('mounts the app while the browser-only printers database has not answered, and keeps reading it (KAN-9701)', async () => {
  let finishFirstRead!: (result: null) => void
  savedRead.mockImplementationOnce(() => new Promise(resolve => { finishFirstRead = resolve })).mockResolvedValue([])
  await import('@/main')
  await vi.waitFor(() => expect(boot.mount).toHaveBeenCalledWith('#app'), { timeout: 5000 })
  expect(boot.appInit).toHaveBeenCalledOnce()
  expect(boot.navigate).not.toHaveBeenCalled()
  const { foreignRegistry, mergeForeignRecords } = await import('@/services/foreign-printers/registry')
  const { readForeign } = await import('@/services/foreign-printers/store')
  await vi.waitFor(() => expect(readForeign).toHaveBeenCalledOnce())
  expect(foreignRegistry.loading).toBe(true)
  // The first read is still pending when the app mounts. A later successful read updates the registry.
  finishFirstRead(null)
  await vi.waitFor(() => expect(mergeForeignRecords).toHaveBeenCalledWith([]))
  expect(readForeign).toHaveBeenCalledTimes(2)
  expect(foreignRegistry.loading).toBe(false)
})

it('cancels the LAN sweep on in-app page navigation', async () => {
  await import('@/main')
  const navigate = boot.afterEach.mock.calls[0][0]
  navigate({ path: '/jobs' }, { path: '/', matched: [] })
  navigate({ path: '/jobs' }, { path: '/jobs', matched: [{}] })
  expect(boot.abortSweep).not.toHaveBeenCalled()
  navigate({ path: '/wifi' }, { path: '/jobs', matched: [{}] })
  expect(boot.abortSweep).toHaveBeenCalledOnce()
})

/**
 * KAN-12618: a page load whose first request the printer's own address refused (no Muon3D session) tries the account
 * route at once, as Try again does, once the account is restored.
 * @vitest-environment-options { "url": "https://app.muon3d.com/" }
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const boot = vi.hoisted(() => ({
  mount: vi.fn(),
  appInit: vi.fn(async () => ({ apiConfig: { socketUrl: '', apiUrl: 'http://192.168.1.9', endpointId: 'ead9ead9' } as Record<string, string>, localRefusal: true })),
  tryAccount: vi.fn(async () => true),
  endpoint: vi.fn(async () => null as string | null),
  gen: { value: 5 },
  held: new Set<string>(),
  check: vi.fn(() => new Promise<void>(() => {})),
  start: vi.fn(async () => {}),
  initCloud: vi.fn(async () => null),
  redirect: vi.fn(() => false),
  navigate: vi.fn(async () => {}),
  retire: vi.fn(),
  openPrinterAt: vi.fn(async () => true),
  ready: null as null | (() => Promise<void>)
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
vi.mock('@/services/muon-cloud/state', () => ({ reconcileStoredSession: vi.fn(), initCloud: boot.initCloud, onPrinterUnlinked: vi.fn() }))
vi.mock('@/services/muon-cloud/centralLogin', () => ({ accountsUnanswered: () => false, checkCentralSession: boot.check, startCentralSignIn: boot.navigate, setPageBusyCheck: vi.fn(), captureCallbackEarly: vi.fn() }))
vi.mock('@/App.vue', () => ({ default: {} }))
vi.mock('@/router', () => ({ default: { onReady: (fn: () => Promise<void>) => { boot.ready = fn }, currentRoute: { name: 'Printers', params: {} }, replace: vi.fn(async () => {}) } }))
vi.mock('@/store', () => ({ default: { commit: vi.fn(), state: { config: { apiUrl: 'http://192.168.1.9' } } } }))
vi.mock('@/services/muon-cloud/account-fallback', () => ({ tryAccountAfterLocalRefusal: boot.tryAccount }))
vi.mock('@/services/muon-cloud/route-choice', () => ({ routeMode: (id: string) => boot.held.has(id) ? 'lan' : 'auto' }))
vi.mock('@/services/people-access/identity', () => ({ connectedEndpointId: boot.endpoint }))
vi.mock('@/services/printer-pages/generation', () => ({ currentOpenGeneration: () => boot.gen.value, noteOpenStarted: () => ++boot.gen.value, sinceAllPrinters: () => () => true, noteBackOnOpen: () => {}, isBackOnOpen: () => false }))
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
vi.mock('@/services/muon-cloud/activate', () => ({ forgetManagedInstance: vi.fn(), forgetUnlinkedPrinter: vi.fn(), activateCloudPrinter: vi.fn(), cancelActivation: vi.fn(), activateLocalPrinter: vi.fn() }))
vi.mock('@/services/muon-cloud/connect-in-place', () => ({ connectInPlace: vi.fn(), permissionLine: vi.fn(), openFailureLine: vi.fn() }))
vi.mock('@/services/control/after-open', () => ({ askAfterOpen: vi.fn(), askBeforeReconnect: vi.fn() }))
vi.mock('@/services/muon-cloud/direct-address', () => ({ answersPlain: vi.fn(), connectByAddress: vi.fn(), directFailure: vi.fn(), stillTheSamePrinter: vi.fn() }))
vi.mock('@/services/muon-cloud/local-session', () => ({ localSession: { instance: null, refused: null } }))
vi.mock('@/services/printer-pages', () => ({ preferSavedPrinterFor: vi.fn(), installPrinterPages: vi.fn(), activeSlug: () => null, isActiveSlug: () => false, openPrinterAt: boot.openPrinterAt, slugForInstance: () => 'newt-ead9', printerPagesState: {}, learnActiveIdentity: vi.fn(async () => null), ownPageHome: () => null, isPrintersOwnPage: () => false }))
vi.mock('@/services/startup/snapshot', () => ({ readSnapshot: vi.fn(), renderCachedState: vi.fn() }))
vi.mock('@/services/startup/idle', () => ({ afterFirstPaint: vi.fn(), fetchFirstPage: vi.fn(), fetchOnPointing: vi.fn(), prefetchRoutes: vi.fn(async () => {}) }))
vi.mock('@/views/Printers.vue', () => ({ default: {} }))
vi.mock('@/views/Overview.vue', () => ({ default: {} }))
vi.mock('@/services/foreign-printers/store', () => ({ readForeign: async () => [], readForeignOutcome: async () => ({ status: 'ok', records: [] }), DB_WRITE_TIMEOUT_MS: 10000 }))
vi.mock('@/services/foreign-printers/registry', () => ({ setForeignRecords: vi.fn(), mergeForeignRecords: vi.fn(), foreignRegistry: { loading: false } }))

beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
  boot.ready = null
  boot.held.clear()
  boot.appInit.mockResolvedValue({ apiConfig: { socketUrl: '', apiUrl: 'http://192.168.1.9', endpointId: 'ead9ead9' }, localRefusal: true })
})

async function load () {
  await import('@/main')
  await vi.waitFor(() => expect(boot.ready).not.toBeNull())
  await boot.ready!()
}

it('tries the account route for the printer the page opened, when its own address refused', async () => {
  await load()
  expect(boot.tryAccount).toHaveBeenCalledWith(expect.objectContaining({ printerId: 'ead9ead9', apiUrl: 'http://192.168.1.9' }))
  expect((boot.tryAccount.mock.calls as unknown as Array<[{ isCurrent: () => boolean }]>)[0][0].isCurrent()).toBe(true)
})

it.each([true, false])('KAN-15312: a local refusal waits for the window and rechecks local only = %s', async local => {
  const { holdStopKey } = await import('@/services/muon-setup/stop-key')
  const { resumeAfterSetup } = await import('@/services/muon-setup/connection')
  const close = holdStopKey({ active: true, overPage: true, stop: vi.fn() })
  try {
    await load()
    await resumeAfterSetup(() => false)
    expect(boot.tryAccount).not.toHaveBeenCalled()
  } finally {
    close()
  }
  if (local) boot.held.add('ead9ead9')
  await resumeAfterSetup(() => false)
  await resumeAfterSetup(() => false)
  expect(boot.tryAccount).toHaveBeenCalledTimes(local ? 0 : 1)
})

it('asks the printer who it is when the saved record has no id', async () => {
  boot.appInit.mockResolvedValue({ apiConfig: { socketUrl: '', apiUrl: 'http://192.168.1.9' }, localRefusal: true })
  boot.endpoint.mockResolvedValueOnce('ffff0000')
  await load()
  expect(boot.tryAccount).toHaveBeenCalledWith(expect.objectContaining({ printerId: 'ffff0000' }))
})

it('is no longer current once another open began', async () => {
  await load()
  boot.gen.value++
  expect((boot.tryAccount.mock.calls as unknown as Array<[{ isCurrent: () => boolean }]>)[0][0].isCurrent()).toBe(false)
})

it('does not touch the account when nothing was refused', async () => {
  boot.appInit.mockResolvedValue({ apiConfig: { socketUrl: '', apiUrl: 'http://192.168.1.9' }, localRefusal: false })
  await load()
  expect(boot.tryAccount).not.toHaveBeenCalled()
})

// A choice of "Connect locally" is held: a reload never moves it onto Muon3D (KAN-12442).
it('leaves a printer held on "Connect locally" where it is: the account is not tried', async () => {
  boot.held.add('ead9ead9')
  await load()
  expect(boot.tryAccount).not.toHaveBeenCalled()
})

// KAN-12763: the last printer, not started on because its name did not answer, is opened once the account is restored.
describe('the printer the page could not start on', () => {
  const restore = async (opensMeanwhile: boolean, setup = false) => {
    boot.appInit.mockResolvedValue({ apiConfig: { socketUrl: '', apiUrl: '' }, localRefusal: false })
    await import('@/main')
    await vi.waitFor(() => expect(boot.ready).not.toBeNull())
    const { deferred } = await import('@/services/muon-cloud/deferred-open')
    deferred.printer = { name: 'Newt ead9', apiUrl: 'https://x.muonlan.net', socketUrl: '', active: true, endpointId: 'ead9ead9' }
    if (opensMeanwhile) boot.gen.value++
    const { default: router } = await import('@/router')
    const before = router.currentRoute.name
    try {
      if (setup) Object.assign(router.currentRoute, { name: 'new-printer' })
      await boot.ready!()
    } finally {
      Object.assign(router.currentRoute, { name: before })
    }
  }

  it('KAN-15312: the account returning during new printer set-up opens no deferred printer', async () => {
    await restore(false, true)
    expect(boot.openPrinterAt).not.toHaveBeenCalled()
  })

  it.each([false, true])('KAN-15312: after leaving set-up restore once unless another printer opened = %s', async another => {
    await restore(false, true)
    if (another) boot.gen.value++
    const { resumeAfterSetup } = await import('@/services/muon-setup/connection')
    await resumeAfterSetup(() => true)
    expect(boot.openPrinterAt).not.toHaveBeenCalled()
    await resumeAfterSetup(() => false)
    await resumeAfterSetup(() => false)
    expect(boot.openPrinterAt).toHaveBeenCalledTimes(another ? 0 : 1)
    if (!another) expect(boot.openPrinterAt).toHaveBeenCalledWith('newt-ead9')
  })

  it('is opened when nothing else was', async () => {
    await restore(false)
    expect(boot.openPrinterAt).toHaveBeenCalledWith('newt-ead9')
  })

  it('is left alone when the person opened another meanwhile', async () => {
    await restore(true)
    expect(boot.openPrinterAt).not.toHaveBeenCalled()
  })
})

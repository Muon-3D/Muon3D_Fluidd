import { createLocalVue, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import VueI18n from 'vue-i18n'
import Vue from 'vue'
import VueRouter from 'vue-router'
import messages from '@/locales/en.yaml'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'
import type { PrintersPage, PrinterTile } from '@/services/printers-page/model'
import type { PrintRoute, PrintRouteResponse, SendDeps } from '@/services/print-many'
import type { ManyPrintParams } from '@/services/slicer-bridge/vendor/printer-client/bridge/protocol'

vi.mock('@/services/muon-cloud/discovery', () => ({
  discoverPrinters: vi.fn(async () => {}),
  refreshCloudNearby: vi.fn(async () => {}),
  refreshKnownPrinters: vi.fn(async () => {}),
  refreshLanStatus: vi.fn(async () => {}),
  lanAddresses: vi.fn(() => []),
  lanFetch: vi.fn(),
  lanOpenLinks: vi.fn(() => []),
  pageIsSecure: vi.fn(() => true),
  discoveryState: { scanning: false, network: '', found: [], cloud: [], cloudChecked: false, finishedAt: 0, blockedByPage: false }
}))
vi.mock('@/services/foreign-printers/live', () => ({
  liveForeign: { records: [], status: {} },
  loadForeign: vi.fn(async () => {}),
  connectAll: vi.fn(async () => {}),
  forget: vi.fn(async () => {})
}))
vi.mock('@/services/muon-ble/nearby', () => ({
  nearbyState: { printers: [], support: 'unsupported', radio: 'on' },
  startNearby: vi.fn(async () => {}),
  stopNearby: vi.fn(),
  lookNearby: vi.fn(),
  isPrinter: vi.fn(() => false),
  dropBluetoothHold: vi.fn(),
  holdBluetooth: vi.fn(),
  releaseBluetoothHold: vi.fn()
}))

const { default: PrintToPrintersDialog } = await import('../PrintToPrintersDialog.vue')

Vue.use(VueI18n)
const i18n = new VueI18n({ locale: 'en', messages: { en: messages } })

const CHECKSUM = 'a'.repeat(64)
const GCODE_BYTES = new TextEncoder().encode([
  'G90',
  'M83',
  'G0 X10 Y10',
  'G1 X20 Y20 E1',
  '; nozzle_diameter = 0.4',
  '; filament_type = PLA',
  '; printable_area = 0x0,200x0,200x180,0x180',
  '; total filament used [g] = 20'
].join('\n'))

function makeRequest (overrides: Partial<ManyPrintParams> = {}): ManyPrintParams {
  return {
    name: 'benchy.gcode',
    body: GCODE_BYTES.slice().buffer,
    checksum: CHECKSUM,
    intent: 'print',
    summary: { printerModel: 'Muon3D M1', nozzleMm: 0.4, material: 'PLA', seconds: 600 },
    ...overrides
  }
}

function makeTile (id: string, name: string, entryOverrides: Partial<DirectoryEntry> = {}): PrinterTile {
  const endpointId = id.padEnd(64, '0').slice(0, 64)
  const key = entryOverrides.key ?? `cloud:${endpointId}`
  const entry: DirectoryEntry = {
    key,
    section: 'cloud',
    name,
    endpointId,
    health: 'online',
    detail: 'Ready',
    host: null,
    active: null,
    linkedTo: 'mine',
    saved: [],
    ...entryOverrides
  }
  return {
    key,
    entry,
    name,
    suffix: null,
    state: 'ready',
    tone: 'ok',
    label: 'Ready',
    detail: 'On this network',
    remote: false,
    job: null,
    groupName: null,
    sharedBy: null
  }
}

function makePage (tiles: PrinterTile[]): PrintersPage {
  return {
    printingNow: [],
    groups: [{ id: 'g1', name: 'Printers', tiles, summary: 'All ready', summaryTone: 'ok', editable: false }],
    found: [],
    offline: [],
    other: [],
    counts: { printers: tiles.length, printing: 0, ready: tiles.length, needsYou: 0, offline: 0, found: 0 },
    welcome: false
  }
}

function makeRoute (handlers: {
  kind?: PrintRoute['kind'];
  onUpload?: () => Promise<PrintRouteResponse> | PrintRouteResponse;
  onStart?: () => Promise<PrintRouteResponse> | PrintRouteResponse;
} = {}): PrintRoute {
  let started = false
  return {
    kind: handlers.kind ?? 'lan',
    async request (method, path) {
      if (method === 'GET' && path.startsWith('/printer/objects/query')) {
        return {
          status: 200,
          json: {
            result: {
              status: {
                print_stats: { state: started ? 'printing' : 'standby', filename: started ? 'benchy.gcode' : '' },
                webhooks: { state: 'ready' },
                toolhead: { axis_minimum: [0, 0, 0], axis_maximum: [220, 220, 220] },
                configfile: { settings: { extruder: { nozzle_diameter: 0.4 } } },
                'filament_switch_sensor filament_sensor_toolhead': { filament_detected: true },
                save_variables: { variables: { muon_material: 'PLA' } }
              }
            }
          }
        }
      }
      if (method === 'GET' && path === '/server/spoolman/spool_id') {
        return { status: 200, json: { result: { spool_id: 1 } } }
      }
      if (method === 'POST' && path === '/server/spoolman/proxy') {
        return { status: 200, json: { result: { response: { id: 1, remaining_weight: 100, filament: { material: 'PLA' } } } } }
      }
      if (method === 'POST' && path === '/server/files/upload') {
        if (handlers.onUpload) return handlers.onUpload()
        return {
          status: 201,
          json: {
            item: { path: 'benchy.gcode', root: 'gcodes', size: GCODE_BYTES.byteLength },
            print_started: false,
            print_queued: false
          }
        }
      }
      if (method === 'POST' && path === '/printer/print/start') {
        const answer = handlers.onStart ? await handlers.onStart() : { status: 200, json: { result: 'ok' } }
        started = answer.status === 200
        return answer
      }
      return { status: 200, json: { result: 'ok' } }
    }
  }
}

function mountDialog (opts: {
  request?: ManyPrintParams | null;
  sendDeps: SendDeps;
  pageState: { page: PrintersPage };
}) {
  const localVue = createLocalVue()
  localVue.use(VueRouter)
  const router = new VueRouter({ mode: 'abstract', routes: [] })
  const storeMock = {
    state: {
      config: { apiUrl: '' },
      printer: { printer: {} },
      socket: { open: false }
    },
    getters: {
      'config/getInstances': [],
      'printer/getTimeEstimates': { eta: 0 },
      'printer/getPrintProgress': 0,
      'printer/getPrintLayer': 0,
      'printer/getPrintLayers': 0
    }
  }
  return mount(PrintToPrintersDialog, {
    localVue,
    router,
    i18n,
    propsData: {
      request: opts.request ?? makeRequest(),
      sendDeps: opts.sendDeps
    },
    computed: {
      page () {
        return opts.pageState.page
      },
      isMobileViewport: () => false
    },
    mocks: {
      $store: storeMock
    },
    stubs: {
      M3Dialog: {
        props: ['value'],
        template: '<div v-if="value" class="m3-dialog"><slot name="title" /><slot /><slot name="actions" /></div>',
        methods: { focus () {} }
      },
      PrinterTileGrid: {
        props: ['page', 'selected'],
        template: '<div class="grid-stub" />'
      },
      'frame-icon': { template: '<i />' },
      'v-progress-circular': { template: '<span class="spinner" />' },
      CloudAccountDialog: true,
      LinkPrinterDialog: true,
      PrinterRouteProblem: true,
      AccessRequestDialog: true,
      BluetoothSetupDialog: true
    }
  })
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('PrintToPrintersDialog', () => {
  it('requires checked print or upload-only for a pinned Library project', async () => {
    const wrapper = mountDialog({
      request: makeRequest({ intent: 'queue', library: { item: 'a73911ac-5e89-4e9c-9090-17edb2b8ef1d', version: 2 } }),
      sendDeps: { resolveRoute: vi.fn() },
      pageState: { page: makePage([makeTile('1', 'Boxwood')]) }
    })
    await wrapper.vm.$nextTick()
    const dialog = wrapper.vm as InstanceType<typeof PrintToPrintersDialog>
    expect(dialog.intentOptions.map(option => option.id)).toEqual(['print', 'upload'])
    expect(dialog.intent).toBe('print')
    dialog.setIntent('queue')
    expect(dialog.intent).toBe('print')
    expect(dialog.canSend).toBe(false)
    wrapper.destroy()
  })

  it.each([true, false])('passes Connect intent only for a check-first found row (%s)', async checkFirst => {
    const wrapper = mountDialog({
      sendDeps: { resolveRoute: vi.fn() },
      pageState: { page: makePage([makeTile('1', 'Boxwood')]) }
    })
    const row = { action: 'set-up', checkFirst, nearby: { endpointId: 'a'.repeat(64) } }
    wrapper.find('.grid-stub').vm.$emit('found-action', { entry: { row } }, 'set-up')
    await wrapper.vm.$nextTick()
    expect(wrapper.findComponent({ name: 'BluetoothSetupDialog' }).props('connectRequested')).toBe(checkFirst)
    wrapper.destroy()
  })

  it('keeps Retry disabled while sending and enables it once stage reaches results', async () => {
    const t1 = makeTile('1', 'Boxwood')
    const t2 = makeTile('2', 'Walnut')
    let releaseBoxwood: (() => void) | null = null
    let walnutShouldFail = true

    const boxwoodRoute = makeRoute({
      onUpload: () => new Promise<PrintRouteResponse>((resolve) => {
        releaseBoxwood = () => resolve({
          status: 201,
          json: { item: { path: 'benchy.gcode', root: 'gcodes', size: GCODE_BYTES.byteLength }, print_started: false, print_queued: false }
        })
      })
    })
    const walnutRoute = makeRoute({
      onUpload: () => walnutShouldFail
        ? { status: 507, json: { error: { message: 'Disk full' } } }
        : { status: 201, json: { item: { path: 'benchy.gcode', root: 'gcodes', size: GCODE_BYTES.byteLength }, print_started: false, print_queued: false } }
    })

    const sendDeps: SendDeps = {
      resolveRoute: (entry) => entry.key === t1.key ? boxwoodRoute : walnutRoute
    }
    const pageState = Vue.observable({ page: makePage([t1, t2]) })
    const wrapper = mountDialog({ sendDeps, pageState })
    const vm = wrapper.vm as any

    vm.toggleKey(t1.key)
    vm.toggleKey(t2.key)
    await Vue.nextTick()
    await vm.checkSelectedPrinters()
    vm.plateClear = true
    await wrapper.vm.$nextTick()

    const sendPromise = vm.startSend()
    await vi.waitFor(() => {
      const retryBtn = wrapper.find('[data-tid="result-retry"]')
      expect(retryBtn.exists()).toBe(true)
    })

    // While Boxwood is still sending, stage is 'sending' and Retry is disabled (and retryRow is a no-op).
    expect(vm.stage).toBe('sending')
    const retryBtn = wrapper.find('[data-tid="result-retry"]')
    expect(retryBtn.attributes('disabled')).toBe('disabled')
    expect(retryBtn.attributes('aria-label')).toBe('Retry Walnut')
    expect(wrapper.find('[data-tid="result-row-status"]').attributes('role')).toBe('status')
    expect(wrapper.find('[data-tid="result-row-status"]').attributes('aria-live')).toBe('polite')

    await vm.retryRow(vm.rows[1])
    expect(vm.rows[1].retrying).toBe(false)

    // Release Boxwood so sendMany finishes -> stage transitions to 'results' and Retry becomes enabled.
    releaseBoxwood!()
    await sendPromise
    await wrapper.vm.$nextTick()

    expect(vm.stage).toBe('results')
    expect(wrapper.find('[data-tid="result-retry"]').attributes('disabled')).toBeUndefined()

    walnutShouldFail = false
    await wrapper.find('[data-tid="result-retry"]').trigger('click')
    const print = () => wrapper.find('[data-tid="result-recheck-print"]')
    await vi.waitFor(() => expect(wrapper.find('[data-tid="result-recheck-plate"]').exists()).toBe(true))
    expect(print().attributes('disabled')).toBe('disabled')
    vm.setRetryPlate(t2.key, true)
    await wrapper.vm.$nextTick()
    await print().trigger('click')
    await vi.waitFor(() => expect(vm.rows[1].result?.outcome).toBe('started'))

    wrapper.destroy()
  })

  it('ignores stale send continuations from an earlier request after a new request opens', async () => {
    const t1 = makeTile('1', 'SlowStart')
    let releaseStaleStart: ((res: PrintRouteResponse) => void) | null = null
    const slowRoute = makeRoute({
      onStart: () => new Promise<PrintRouteResponse>((resolve) => {
        releaseStaleStart = resolve
      })
    })
    const sendDeps: SendDeps = { resolveRoute: () => slowRoute }
    const pageState = Vue.observable({ page: makePage([t1]) })
    const wrapper = mountDialog({ sendDeps, pageState })
    const vm = wrapper.vm as any

    vm.toggleKey(t1.key)
    await Vue.nextTick()
    await vm.checkSelectedPrinters()
    vm.plateClear = true
    const firstSend = vm.startSend()
    await vi.waitFor(() => expect(releaseStaleStart).not.toBeNull())

    // Bridge closes the first request and opens a brand-new print.many request before the start POST settles.
    await wrapper.setProps({ request: null })
    await wrapper.setProps({ request: makeRequest({ name: 'next.gcode' }) })
    await wrapper.vm.$nextTick()

    const progressCountBefore = (wrapper.emitted('progress') ?? []).length
    expect(vm.stage).toBe('pick')
    expect(vm.rows).toEqual([])

    // Now the stale start POST resolves.
    releaseStaleStart!({ status: 200, json: { result: 'ok' } })
    await firstSend
    await wrapper.vm.$nextTick()

    // Next request's picker, rows, progress and done events must remain untouched.
    expect(vm.stage).toBe('pick')
    expect(vm.rows).toEqual([])
    expect((wrapper.emitted('progress') ?? []).length).toBe(progressCountBefore)
    expect(wrapper.emitted('done')).toBeUndefined()

    wrapper.destroy()
  })

  it('never sends a print again on the old plate confirmation: another job may have left a part there', async () => {
    const tile = makeTile('1', 'Boxwood')
    let uploads = 0
    const route = makeRoute({
      onUpload: () => {
        uploads++
        return uploads === 1
          ? { status: 507, json: { error: { message: 'Disk full' } } }
          : { status: 201, json: { item: { path: 'benchy.gcode', root: 'gcodes', size: GCODE_BYTES.byteLength }, print_started: false, print_queued: false } }
      }
    })
    const wrapper = mountDialog({ sendDeps: { resolveRoute: () => route }, pageState: Vue.observable({ page: makePage([tile]) }) })
    const vm = wrapper.vm as any
    vm.toggleKey(tile.key)
    await Vue.nextTick()
    await vm.checkSelectedPrinters()
    vm.plateClear = true
    await vm.startSend()
    expect(vm.rows[0].result?.outcome).toBe('failed')

    await vm.retryRow(vm.rows[0])
    await vm.askRetry(vm.rows[0])
    await vm.retryRow(vm.rows[0])
    expect(uploads).toBe(1)

    vm.setRetryPlate(tile.key, true)
    // Checking again asks for the plate again.
    await vm.askRetry(vm.rows[0])
    await vm.retryRow(vm.rows[0])
    expect(uploads).toBe(1)
    vm.setRetryPlate(tile.key, true)
    await vm.retryRow(vm.rows[0])
    expect(uploads).toBe(2)
    expect(vm.rows[0].result?.outcome).toBe('started')
    wrapper.destroy()
  })

  it('refreshes the entry from page on retry (picks up updated LAN URL / revoked viewer access)', async () => {
    const id = '1'.padEnd(64, '0')
    const initialTile = makeTile('1', 'Walnut', {
      cloud: {
        id,
        name: 'Walnut',
        model: 'Muon3D M1',
        version: '1.0.0',
        linked_at: 1,
        last_seen: 2,
        online: true,
        online_since: 1,
        role: 'operator',
        shared: true
      }
    })

    const seenEntries: DirectoryEntry[] = []
    let attempt = 0
    const sendDeps: SendDeps = {
      resolveRoute: (entry) => {
        return makeRoute({
          onUpload: () => {
            seenEntries.push(entry)
            attempt++
            return attempt === 1
              ? { status: 507, json: { error: { message: 'Disk full' } } }
              : { status: 201, json: { item: { path: 'benchy.gcode', root: 'gcodes', size: GCODE_BYTES.byteLength }, print_started: false, print_queued: false } }
          }
        })
      }
    }

    const pageState = Vue.observable({ page: makePage([initialTile]) })
    const wrapper = mountDialog({ sendDeps, pageState })
    const vm = wrapper.vm as any

    vm.toggleKey(initialTile.key)
    await Vue.nextTick()
    await vm.checkSelectedPrinters()
    vm.plateClear = true
    await vm.startSend()
    expect(vm.rows[0].result?.outcome).toBe('failed')
    expect(seenEntries).toHaveLength(1)

    // Before retry, the owner revokes print access (role changes to viewer) in live page state.
    const revokedTile = makeTile('1', 'Walnut', {
      cloud: {
        ...initialTile.entry.cloud!,
        role: 'viewer'
      }
    })
    pageState.page = makePage([revokedTile])
    await wrapper.vm.$nextTick()

    await vm.askRetry(vm.rows[0])
    // printAccess rejects a viewer before the printer is read or sent anything.
    expect(vm.reviewErrors[initialTile.key]).toMatch(/Could not read this printer/)
    vm.setRetryPlate(initialTile.key, true)
    await vm.retryRow(vm.rows[0])
    expect(seenEntries).toHaveLength(1)

    // Also verify when entry is updated with a new LAN address (still operator), retry sends the fresh entry.
    const refreshedTile = makeTile('1', 'Walnut', {
      cloud: initialTile.entry.cloud,
      lan: {
        host: '192.168.1.99',
        apiUrl: 'http://192.168.1.99',
        name: 'Walnut',
        endpointId: id,
        link: { phase: 'linked' }
      }
    })
    pageState.page = makePage([refreshedTile])
    await wrapper.vm.$nextTick()

    await vm.askRetry(vm.rows[0])
    vm.setRetryPlate(initialTile.key, true)
    await vm.retryRow(vm.rows[0])
    expect(seenEntries).toHaveLength(2)
    expect(seenEntries[1].lan?.apiUrl).toBe('http://192.168.1.99')
    expect(vm.rows[0].result?.outcome).toBe('started')

    wrapper.destroy()
  })

  it('serializes concurrent Bluetooth retries so two BLE transfers never overlap', async () => {
    const b1 = makeTile('1', 'BLE-1', { route: 'bluetooth' })
    const b2 = makeTile('2', 'BLE-2', { route: 'bluetooth' })
    let failInitial = true
    let bleActive = 0
    let blePeak = 0

    const makeBleRoute = () => makeRoute({
      kind: 'bluetooth',
      onUpload: async () => {
        if (failInitial) return { status: 500, json: { error: { message: 'Temporary error' } } }
        bleActive++
        if (bleActive > blePeak) blePeak = bleActive
        await new Promise(resolve => setTimeout(resolve, 15))
        bleActive--
        return { status: 201, json: { item: { path: 'benchy.gcode', root: 'gcodes', size: GCODE_BYTES.byteLength }, print_started: false, print_queued: false } }
      }
    })

    const sendDeps: SendDeps = { resolveRoute: () => makeBleRoute() }
    const pageState = Vue.observable({ page: makePage([b1, b2]) })
    const wrapper = mountDialog({ sendDeps, pageState })
    const vm = wrapper.vm as any

    vm.toggleKey(b1.key)
    vm.toggleKey(b2.key)
    await Vue.nextTick()
    await vm.checkSelectedPrinters()
    vm.plateClear = true
    await vm.startSend()
    expect(vm.stage).toBe('results')

    failInitial = false
    await Promise.all([vm.askRetry(vm.rows[0]), vm.askRetry(vm.rows[1])])
    vm.setRetryPlate(b1.key, true)
    vm.setRetryPlate(b2.key, true)
    await Promise.all([vm.retryRow(vm.rows[0]), vm.retryRow(vm.rows[1])])
    expect(blePeak).toBe(1)
    expect(vm.rows[0].result?.outcome).toBe('started')
    expect(vm.rows[1].result?.outcome).toBe('started')

    wrapper.destroy()
  })

  it('resets plateClear when adding printers and supports keyboard arrows on the intent radiogroup', async () => {
    const t1 = makeTile('1', 'Boxwood')
    const t2 = makeTile('2', 'Walnut')
    const sendDeps: SendDeps = { resolveRoute: () => makeRoute() }
    const pageState = Vue.observable({ page: makePage([t1, t2]) })
    const wrapper = mountDialog({ sendDeps, pageState })
    const vm = wrapper.vm as any

    vm.toggleKey(t1.key)
    vm.plateClear = true
    expect(vm.plateClear).toBe(true)

    // Adding another printer via toggleKey resets plateClear.
    vm.toggleKey(t2.key)
    expect(vm.plateClear).toBe(false)

    // Removing a printer does not block ticking, and Select all ready when adding resets plateClear.
    vm.toggleKey(t2.key)
    vm.plateClear = true
    vm.toggleSelectAllReady()
    expect(vm.selectedKeys).toEqual([t1.key, t2.key])
    expect(vm.plateClear).toBe(false)

    // Radiogroup ArrowRight / ArrowLeft switches intent.
    const printRadio = wrapper.find('[data-tid="intent-print"]')
    await printRadio.trigger('keydown', { key: 'ArrowRight' })
    expect(vm.intent).toBe('queue')
    const queueRadio = wrapper.find('[data-tid="intent-queue"]')
    await queueRadio.trigger('keydown', { key: 'ArrowLeft' })
    expect(vm.intent).toBe('print')

    wrapper.destroy()
  })

  it('openUnconfirmed keeps the dialog open if openEntry fails and emits done once afterOpen runs', async () => {
    const t1 = makeTile('1', 'Unconfirmed')
    const sendDeps: SendDeps = { resolveRoute: () => makeRoute() }
    const pageState = Vue.observable({ page: makePage([t1]) })
    const wrapper = mountDialog({ sendDeps, pageState })
    const vm = wrapper.vm as any

    vm.stage = 'results'
    vm.rows = [{
      key: t1.key,
      name: t1.name,
      entry: t1.entry,
      phase: 'done',
      sent: null,
      total: null,
      result: { key: t1.key, name: t1.name, outcome: 'failed', error: { kind: 'unconfirmed', message: 'Check it' } },
      retrying: false
    }]

    // Failed openEntry: afterOpen is not called -> dialog stays open (no done emitted).
    const openEntrySpy = vi.spyOn(vm, 'openEntry').mockResolvedValue(false)
    vm.openUnconfirmed(vm.rows[0])
    await Promise.resolve()
    expect(openEntrySpy).toHaveBeenCalledTimes(1)
    expect(wrapper.emitted('done')).toBeUndefined()

    // Successful openEntry calls afterOpen -> emits done.
    openEntrySpy.mockImplementation(async () => {
      vm.afterOpen()
      return true
    })
    vm.openUnconfirmed(vm.rows[0])
    await Promise.resolve()
    expect(wrapper.emitted('done')).toHaveLength(1)

    wrapper.destroy()
  })

  it('openUnconfirmed does not emit done or navigate if request closes before openEntry settles', async () => {
    const t1 = makeTile('1', 'Unconfirmed')
    const sendDeps: SendDeps = { resolveRoute: () => makeRoute() }
    const pageState = Vue.observable({ page: makePage([t1]) })
    const wrapper = mountDialog({ sendDeps, pageState })
    const vm = wrapper.vm as any

    vm.stage = 'results'
    vm.rows = [{
      key: t1.key,
      name: t1.name,
      entry: t1.entry,
      phase: 'done',
      sent: null,
      total: null,
      result: { key: t1.key, name: t1.name, outcome: 'failed', error: { kind: 'unconfirmed', message: 'Check it' } },
      retrying: false
    }]

    const pushSpy = vi.spyOn(vm.$router, 'push')
    let releaseOpen!: () => void
    vi.spyOn(vm, 'openEntry').mockImplementation(() => new Promise<boolean>((resolve) => {
      releaseOpen = () => {
        vm.afterOpen()
        resolve(true)
      }
    }))

    vm.openUnconfirmed(vm.rows[0])
    expect(vm.navigateAfterOpen).toBe(true)

    // Bridge aborts the request while openEntry is still pending.
    await wrapper.setProps({ request: null })
    expect(vm.navigateAfterOpen).toBe(false)

    releaseOpen()
    await Promise.resolve()
    expect(wrapper.emitted('done')).toBeUndefined()
    expect(pushSpy).not.toHaveBeenCalled()

    wrapper.destroy()
  })
})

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

const { notePrintInterrupted } = await import('@/services/print-start/interrupt')

const CHECKSUM = 'a'.repeat(64)
const GCODE_BYTES = new TextEncoder().encode('G28\nM84\n')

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
  return {
    kind: handlers.kind ?? 'lan',
    async request (method, path) {
      if (method === 'GET' && path === '/server/job_queue/status') return { status: 404, json: {} }
      if (method === 'GET' && path.startsWith('/printer/objects/query')) {
        return { status: 200, json: { result: { status: { print_stats: { state: 'standby', filename: '' } } } } }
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
        if (handlers.onStart) return handlers.onStart()
        return { status: 200, json: { result: 'ok' } }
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
      $store: storeMock,
      // A Retry asks about the plate: yes, unless a test says otherwise.
      $confirm: async () => true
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
    vm.plates = [...vm.selectedKeys]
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
    vm.plates = [...vm.selectedKeys]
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
        seenEntries.push(entry)
        attempt++
        return makeRoute({
          onUpload: () => attempt === 1
            ? { status: 507, json: { error: { message: 'Disk full' } } }
            : { status: 201, json: { item: { path: 'benchy.gcode', root: 'gcodes', size: GCODE_BYTES.byteLength }, print_started: false, print_queued: false } }
        })
      }
    }

    const pageState = Vue.observable({ page: makePage([initialTile]) })
    const wrapper = mountDialog({ sendDeps, pageState })
    const vm = wrapper.vm as any

    vm.toggleKey(initialTile.key)
    vm.plates = [...vm.selectedKeys]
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

    await vm.retryRow(vm.rows[0])
    // printAccess rejects viewer BEFORE resolveRoute is called a second time!
    expect(seenEntries).toHaveLength(1)
    expect(vm.rows[0].result).toMatchObject({
      outcome: 'failed',
      error: { kind: 'forbidden' }
    })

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
    vm.plates = [...vm.selectedKeys]
    await vm.startSend()
    expect(vm.stage).toBe('results')

    failInitial = false
    await Promise.all([vm.retryRow(vm.rows[0]), vm.retryRow(vm.rows[1])])
    expect(blePeak).toBe(1)
    expect(vm.rows[0].result?.outcome).toBe('started')
    expect(vm.rows[1].result?.outcome).toBe('started')

    wrapper.destroy()
  })

  it('asks no plate tick of a printer that is printing, for its queue (KAN-13309)', async () => {
    const t1 = makeTile('1', 'Boxwood')
    const t2 = makeTile('2', 'Walnut')
    const pageState = Vue.observable({ page: makePage([t1, t2]) })
    const wrapper = mountDialog({ sendDeps: { resolveRoute: () => makeRoute() }, pageState })
    const vm = wrapper.vm as any

    vm.setIntent('queue')
    vm.toggleKey(t1.key)
    vm.toggleKey(t2.key)
    pageState.page.groups[0].tiles[0].state = 'printing'
    await wrapper.vm.$nextTick()
    expect(wrapper.find(`[data-tid="print-many-plate-${t1.key}"]`).exists()).toBe(false)
    expect(wrapper.find(`[data-tid="print-many-plate-${t2.key}"]`).exists()).toBe(true)
    wrapper.destroy()
  })

  it.each([
    ['print', 'It\'s empty, print'],
    ['queue', 'It\'s empty, add']
  ])('asks again before a Retry, so a yes for one attempt (%s) starts no later one (KAN-13309)', async (intent, button) => {
    const t1 = makeTile('1', 'Boxwood')
    // Refused the first time; by the Retry another print has run and finished.
    let state = 'standby'
    let refuse = true
    const sent: string[] = []
    const plain = makeRoute({ onUpload: () => refuse ? { status: 507, json: { error: { message: 'Disk full' } } } : { status: 201, json: { item: { path: 'benchy.gcode', root: 'gcodes', size: GCODE_BYTES.byteLength }, print_started: false, print_queued: false } } })
    const route: PrintRoute = {
      kind: 'lan',
      async request (method, path, ...rest) {
        if (method === 'POST') sent.push(path)
        if (method === 'GET' && path.startsWith('/printer/objects/query')) return { status: 200, json: { result: { status: { print_stats: { state, filename: '' } } } } }
        return plain.request(method, path, ...rest)
      }
    }
    const wrapper = mountDialog({ sendDeps: { resolveRoute: () => route }, pageState: { page: makePage([t1]) } })
    const vm = wrapper.vm as any
    vm.setIntent(intent)
    vm.toggleKey(t1.key)
    vm.setPlate(t1.key, true)
    await vm.startSend()
    expect(vm.rows[0].result?.outcome).toBe('failed')

    refuse = false
    state = 'complete'
    sent.length = 0
    const confirm = vi.fn(async () => false)
    vm.$confirm = confirm
    await vm.retryRow(vm.rows[0])
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('Boxwood'), expect.objectContaining({ buttonTrueText: button, safeFirst: true }))
    expect(sent).toEqual([])
    expect(vm.rows[0].result?.outcome).toBe('failed')

    confirm.mockResolvedValue(true)
    await vm.retryRow(vm.rows[0])
    expect(sent).toEqual(['/server/files/upload', intent === 'print' ? '/printer/print/start' : '/server/job_queue/job'])
    // No tick outlives the send it was for.
    expect(vm.plates).toEqual([])
    wrapper.destroy()
  })

  it.each(['print', 'queue'])('a stop pressed while a Retry is asking (%s) starts and adds nothing (KAN-13897)', async intent => {
    const t1 = makeTile('1', 'Boxwood')
    const sent: string[] = []
    let refuse = true
    const plain = makeRoute({ onUpload: () => refuse ? { status: 507, json: { error: { message: 'Disk full' } } } : { status: 201, json: { item: { path: 'benchy.gcode', root: 'gcodes', size: GCODE_BYTES.byteLength }, print_started: false, print_queued: false } } })
    const route: PrintRoute = {
      kind: 'lan',
      async request (method, path, ...rest) {
        if (method === 'POST') sent.push(path)
        return plain.request(method, path, ...rest)
      }
    }
    const wrapper = mountDialog({ sendDeps: { resolveRoute: () => route }, pageState: { page: makePage([t1]) } })
    const vm = wrapper.vm as any
    vm.setIntent(intent)
    vm.toggleKey(t1.key)
    vm.setPlate(t1.key, true)
    await vm.startSend()
    refuse = false
    sent.length = 0
    vm.$confirm = async () => { notePrintInterrupted(); return true }
    await vm.retryRow(vm.rows[0])
    expect(sent).toEqual(['/server/files/upload'])
    expect(vm.rows[0].result?.outcome).toBe('uploaded')
    wrapper.destroy()
  })

  it.each([
    ['print', 'A printer without a tick only gets the file: nothing starts on it.'],
    ['queue', 'A printer without a tick gets the file, and is added to its queue only if that can\'t warm its bed.']
  ])('says before Send what a printer without a tick gets (%s, KAN-13897)', async (intent, words) => {
    const t1 = makeTile('1', 'Boxwood')
    const wrapper = mountDialog({ sendDeps: { resolveRoute: () => makeRoute() }, pageState: { page: makePage([t1]) } })
    const vm = wrapper.vm as any
    vm.setIntent(intent)
    vm.toggleKey(t1.key)
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[data-tid="print-many-untick"]').text()).toBe(words)
    wrapper.destroy()
  })

  it('offers Retry on a row that says Uploaded, not started, and asks about the plate again (KAN-13897)', async () => {
    const t1 = makeTile('1', 'Boxwood')
    const sent: string[] = []
    const plain = makeRoute()
    const route: PrintRoute = {
      kind: 'lan',
      async request (method, path, ...rest) {
        if (method === 'POST') sent.push(path)
        return plain.request(method, path, ...rest)
      }
    }
    const wrapper = mountDialog({ sendDeps: { resolveRoute: () => route }, pageState: { page: makePage([t1]) } })
    const vm = wrapper.vm as any
    vm.toggleKey(t1.key)
    await vm.startSend()
    await wrapper.vm.$nextTick()
    // Said once, not 'Uploaded · Uploaded, not started'.
    expect(wrapper.find('[data-tid="result-row-status"]').text()).toBe('Uploaded, not started: the plate of Boxwood isn\'t confirmed.')
    const confirm = vi.fn(async () => true)
    vm.$confirm = confirm
    sent.length = 0
    await wrapper.find('[data-tid="result-retry"]').trigger('click')
    await vi.waitFor(() => expect(vm.rows[0].result?.outcome).toBe('started'))
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(sent).toEqual(['/server/files/upload', '/printer/print/start'])
    wrapper.destroy()
  })

  it('offers no Retry on a file that was only meant to be uploaded', async () => {
    const t1 = makeTile('1', 'Boxwood')
    const wrapper = mountDialog({ sendDeps: { resolveRoute: () => makeRoute() }, pageState: { page: makePage([t1]) } })
    const vm = wrapper.vm as any
    vm.setIntent('upload')
    vm.toggleKey(t1.key)
    await vm.startSend()
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[data-tid="result-retry"]').exists()).toBe(false)
    wrapper.destroy()
  })

  it('drops a printer\'s tick when it starts printing (KAN-13309)', async () => {
    const t1 = makeTile('1', 'Boxwood')
    const pageState = Vue.observable({ page: makePage([t1]) })
    const wrapper = mountDialog({ sendDeps: { resolveRoute: () => makeRoute() }, pageState })
    const vm = wrapper.vm as any
    vm.setIntent('queue')
    vm.toggleKey(t1.key)
    vm.setPlate(t1.key, true)
    pageState.page.groups[0].tiles[0].state = 'printing'
    await wrapper.vm.$nextTick()
    pageState.page.groups[0].tiles[0].state = 'ready'
    await wrapper.vm.$nextTick()
    expect(vm.plates).toEqual([])
    wrapper.destroy()
  })

  it('keeps a plate tick for each printer and supports keyboard arrows on the intent radiogroup', async () => {
    const t1 = makeTile('1', 'Boxwood')
    const t2 = makeTile('2', 'Walnut')
    const sendDeps: SendDeps = { resolveRoute: () => makeRoute() }
    const pageState = Vue.observable({ page: makePage([t1, t2]) })
    const wrapper = mountDialog({ sendDeps, pageState })
    const vm = wrapper.vm as any

    vm.toggleKey(t1.key)
    vm.toggleKey(t2.key)
    await wrapper.vm.$nextTick()
    // One tick for each, none for all, and sending does not wait for them.
    expect(wrapper.findAll('[data-tid="print-many-plates"] input')).toHaveLength(2)
    expect(vm.canSend).toBe(true)
    await wrapper.find(`[data-tid="print-many-plate-${t1.key}"] input`).setChecked()
    expect(vm.plates).toEqual([t1.key])

    // Picked again, a printer is not ticked any more.
    vm.toggleKey(t1.key)
    vm.toggleKey(t1.key)
    expect(vm.plates).toEqual([])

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

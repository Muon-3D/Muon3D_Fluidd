import StateMixin from '@/mixins/state'
import { useStopRoutes } from '@/services/control/emergency-stop'
import Vue from 'vue'
import { mount, shallowMount, type Wrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ControlMixin from '@/mixins/control'
import JobTile from '@/components/widgets/overview/tiles/JobTile.vue'
import OverviewActions from '@/components/overview/OverviewActions.vue'
import Jobs from '@/views/Jobs.vue'
import Camera from '@/views/Camera.vue'
import MaintenanceChecks from '@/components/maintenance/MaintenanceCalibration.vue'
import SoftwareSettings from '@/components/settings/SoftwareSettings.vue'
import CommandBar from '@/components/layout/CommandBar.vue'
import PrinterTileCard from '@/components/printers/PrinterTileCard.vue'
import { cloudControlBlocked, homeCardMenuRows, type HomeCardMenuContext } from '@/components/printers/home-card-menu'
import { panelStore, panelStubs, waits } from '@/components/control/__tests__/panel-fixture'
import { cloudState } from '@/services/muon-cloud/state'
import { printerTransportBinding } from '@/services/managed-session/httpTransportBinding'
import { activePrintTile, mountPrintingNow, pressShiftP } from './printers-authority-fixture'

const socket = vi.hoisted(() => ({
  printerGcodeScript: vi.fn(),
  printerEmergencyStop: vi.fn().mockResolvedValue({ result: 'ok' }),
  printerPrintPause: vi.fn(),
  printerPrintResume: vi.fn(),
  printerPrintCancel: vi.fn(),
  serverJobQueueStart: vi.fn(),
  machineUpdateClient: vi.fn(),
  printerRestart: vi.fn(),
  printerFirmwareRestart: vi.fn(),
  machineReboot: vi.fn(),
  machineShutdown: vi.fn(),
  serverFilesGetDirectory: vi.fn(),
  serverHistoryList: vi.fn(),
  serverHistoryTotals: vi.fn()
}))
vi.mock('@/api/socketActions', () => ({ SocketActions: socket }))
// A start reads the printer first (KAN-13311): this one is idle.
vi.mock('@/api/httpClientActions', async original => {
  const { httpClientActions } = await original() as { httpClientActions: Record<string, unknown> }
  const { fresh } = await import('@/services/print-start/__tests__/fresh')
  return { httpClientActions: Object.assign(httpClientActions, { get: async () => fresh() }) }
})
vi.mock('@/services/updates/watch', () => ({
  updateWatch: { status: null, remembered: null },
  currentOutcome: () => null,
  installStarted: vi.fn(),
  poll: vi.fn()
}))
vi.mock('@/services/printer-pages', () => ({ activeSlug: () => 'hazel', isForeignSlug: () => false, knownPrinters: () => [] }))
vi.mock('@/services/muon-cloud/directory', () => ({ savedName: () => 'Hazel', savedUpdates: () => [] }))
// The dev-mode gates ask the printer over the network and import the router, which would stop this file's $route mocks.
vi.mock('@/services/gates', () => ({ gateState: { epoch: 0 }, valueFor: () => null, refreshCanManageAccess: vi.fn(), refreshGateDevMode: vi.fn() }))
vi.mock('@/services/slicer-bridge/slicerUrl', () => ({ slicerPresence: { state: 'absent' } }))

interface Fixture {
  wrapper: Wrapper<Vue>
  store: ReturnType<typeof panelStore>
  confirm: ReturnType<typeof vi.fn>
}

type CaseName = 'viewer' | 'operator' | 'disconnected' | 'klipper-not-ready'
interface MatrixRow {
  name: string
  command: keyof typeof socket
  mount: () => Fixture
  invoke: (fixture: Fixture) => unknown | Promise<unknown>
  control?: string
  needsKlipper?: boolean
  confirm?: boolean
}

function base (component: any, options: Record<string, any> = {}): Fixture {
  const { computed = {}, stubs = {}, ...rest } = options
  const store = panelStore()
  store.getters['server/componentSupport'] = () => true
  store.getters['history/getUniqueHistory'] = () => []
  store.getters['config/getDisplayName'] = 'Hazel'
  store.getters['files/getRootFiles'] = () => []
  store.getters['files/getCurrentPathByRoot'] = () => ''
  store.getters['files/getDirectory'] = () => undefined
  store.getters['files/getRootProperties'] = () => ({})
  store.getters['macros/getVisibleMacros'] = []
  const confirm = vi.fn().mockResolvedValue(true)
  const wrapper = shallowMount(component, {
    mocks: {
      $store: store,
      $waits: waits,
      $confirm: confirm,
      // 404 = a printer without /update/install: the install falls back to the socket call this matrix counts.
      $httpClient: { get: vi.fn().mockResolvedValue({ status: 404 }), post: vi.fn().mockResolvedValue({ status: 404 }) },
      $route: Vue.observable({ params: { printer: 'hazel' }, fullPath: '/hazel', meta: {} }),
      $router: { push: vi.fn().mockResolvedValue(undefined) },
      $vuetify: { breakpoint: { mdAndDown: false } }
    },
    computed: { isMobileViewport: () => false, ...computed },
    stubs: { ...panelStubs, 'router-link': true, ...stubs },
    ...rest
  })
  return { wrapper, store, confirm }
}

function controlHarness (): Fixture {
  const store = panelStore()
  store.getters['printer/getAllFans'] = [{ name: 'fan', type: 'fan', speed: 0, controllable: true }]
  store.getters['printer/getPins'] = [{ name: 'caselight', value: 0, pwm: true }]
  store.getters['macros/getMacros'] = [{ name: 'PARK', gcode: 'G1 X0', visible: true }]
  const confirm = vi.fn().mockResolvedValue(true)
  const wrapper = mount({ mixins: [ControlMixin], render (this: any, h: any) { return h('button', { attrs: { disabled: !this.controlReady } }, 'action') } }, {
    mocks: { $store: store, $waits: waits, $confirm: confirm, $route: { params: { printer: 'hazel' } } }
  })
  return { wrapper, store, confirm }
}

function overview (): Fixture {
  const fixture = base(JobTile, { stubs: { 'first-layer-nudges': true, 'router-link': true } })
  fixture.store.getters['printer/getPrinterState'] = 'printing'
  fixture.store.state.printer.printer.print_stats = { filename: 'part.gcode', total_duration: 10 }
  return fixture
}

function overviewHeader (state: 'printing' | 'paused' = 'printing'): Fixture {
  const fixture = base(OverviewActions)
  fixture.store.getters['printer/getPrinterState'] = state
  return fixture
}

function jobs (): Fixture {
  const fixture = base(Jobs, {
    computed: { queue: () => [{ job_id: 'q1', filename: 'part.gcode' }], jobFiles: () => [], history: () => [], printerName: () => 'Hazel' },
    stubs: { 'job-menu': true, 'file-name-dialog': true, 'v-dialog': true, 'tone-pill': true, 'frame-icon': true, 'router-link': true }
  })
  fixture.store.getters['server/componentSupport'] = () => true
  return fixture
}

function maintenance (): Fixture {
  const fixture = base(MaintenanceChecks, { computed: { checks: () => [{ id: 'shaper', title: 'Input shaper', gcode: 'SHAPER_CALIBRATE', wait: 'shaper', confirm: 'Run calibration?', status: { text: 'Due', tone: 'due', due: true } }], savePending: () => false } })
  fixture.store.getters['printer/getHomedAxes'] = () => true
  return fixture
}

function software (): Fixture {
  const fixture = base(SoftwareSettings, {
    computed: {
      printerName: () => 'Hazel',
      status: () => ({ update_available: true, current_version: '1', target_version: '2' }),
      unavailableText: () => '',
      others: () => [],
      enableNotifications: () => true,
      active: () => false,
      locked: () => false
    },
    stubs: { 'toggle-switch': true, 'task-fold': true, 'router-link': true }
  })
  Vue.set(fixture.store.state, 'version', { version_info: { MuonOS: { configured_type: 'ota' } }, busy: false })
  fixture.store.getters['config/getDisplayName'] = 'Hazel'
  return fixture
}

function palette (): Fixture {
  const fixture = base(CommandBar, {
    computed: { sectionContext: () => ({ foreign: false, camera: null }) },
    stubs: { 'v-dialog': { props: ['value'], template: '<div v-if="value"><slot /></div>' } }
  })
  fixture.store.getters['config/getDisplayName'] = 'Hazel'
  return fixture
}

const rows: MatrixRow[] = [
  { name: 'Overview / pause print', command: 'printerPrintPause', mount: overview, control: '[data-tid="job-pause"]', invoke: f => (f.wrapper.vm as any).pauseCurrent() },
  { name: 'Overview / stop print', command: 'printerPrintCancel', mount: overview, control: '[data-tid="job-stop"]', confirm: true, invoke: f => (f.wrapper.vm as any).stopCurrent() },
  { name: 'Overview header / pause print', command: 'printerPrintPause', mount: overviewHeader, control: '[data-tid="overview-pause"]', invoke: f => (f.wrapper.vm as any).pauseOrResume() },
  { name: 'Overview header / stop print', command: 'printerPrintCancel', mount: overviewHeader, control: '[data-tid="overview-stop"]', confirm: true, invoke: f => (f.wrapper.vm as any).stopPrint() },
  { name: 'Control Move / home', command: 'printerGcodeScript', mount: controlHarness, control: 'button', invoke: f => (f.wrapper.vm as any).home() },
  { name: 'Control Heat / set nozzle', command: 'printerGcodeScript', mount: controlHarness, control: 'button', invoke: f => (f.wrapper.vm as any).setHeater((f.wrapper.vm as any).nozzle, 220) },
  { name: 'Control Speed / speed factor', command: 'printerGcodeScript', mount: controlHarness, control: 'button', invoke: f => (f.wrapper.vm as any).setSpeed(90) },
  { name: 'Control Filament / flow', command: 'printerGcodeScript', mount: controlHarness, control: 'button', invoke: f => (f.wrapper.vm as any).setFlow(95) },
  { name: 'Control Fans / fan output', command: 'printerGcodeScript', mount: controlHarness, control: 'button', invoke: f => (f.wrapper.vm as any).setFan((f.wrapper.vm as any).fans[0], 50) },
  { name: 'Control Macros / run macro', command: 'printerGcodeScript', mount: controlHarness, control: 'button', invoke: f => (f.wrapper.vm as any).sendTypedGcode('PARK') },
  { name: 'Control actions / restart', command: 'printerGcodeScript', mount: controlHarness, control: 'button', confirm: true, needsKlipper: false, invoke: f => (f.wrapper.vm as any).sendTypedGcode('RESTART') },
  { name: 'Maintenance / input-shaper calibration', command: 'printerGcodeScript', mount: maintenance, confirm: true, invoke: f => (f.wrapper.vm as any).runCheck((f.wrapper.vm as any).checks[0]) },
  { name: 'Jobs / start queue', command: 'serverJobQueueStart', mount: jobs, control: '[data-tid="jobs-queue-start"]', invoke: f => (f.wrapper.vm as any).startQueue() },
  { name: 'Camera / case light', command: 'printerGcodeScript', mount: () => { const f = base(Camera, { computed: { cameras: () => [], lightsPin: () => ({ name: 'caselight', value: 0, pwm: true }), hasLights: () => true }, stubs: { 'camera-item': true, 'camera-actions': true, 'router-link': true } }); return f }, invoke: f => (f.wrapper.vm as any).setLights(true) },
  { name: 'Settings / install MuonOS update', command: 'machineUpdateClient', mount: software, control: '[data-tid="software-install"]', confirm: true, needsKlipper: true, invoke: f => (f.wrapper.vm as any).install() },
  { name: 'Ctrl K / typed G-code', command: 'printerGcodeScript', mount: palette, invoke: async f => { await f.wrapper.setData({ open: true, query: '> M105' }); await (f.wrapper.vm as any).runAt(0) } }
]

function setCase (fixture: Fixture, name: CaseName) {
  const { store } = fixture
  store.state.config.apiUrl = 'https://muon-cloud.invalid'
  cloudState.activePrinterId = 'hazel'
  cloudState.printers = [{ id: 'hazel', name: 'Hazel', model: 'M1', version: 'test', linked_at: 0, last_seen: 0, online_since: null, online: true, role: name === 'viewer' ? 'viewer' : 'operator' }]
  printerTransportBinding.remote = true
  if (name === 'disconnected') store.getters['socket/getConnectionState'] = false
  if (name === 'klipper-not-ready') { store.getters['printer/getKlippyReady'] = false; store.getters['printer/getKlippyConnected'] = false }
}

async function runCase (row: MatrixRow, name: CaseName) {
  const fixture = row.mount()
  try {
    setCase(fixture, name)
    await Vue.nextTick()
    if (name === 'viewer' && row.control) {
      const button = fixture.wrapper.find(row.control)
      expect(button.exists(), `${row.name} [viewer]: control must render for its disabled-state assertion`).toBe(true)
      expect(button.attributes('disabled'), `${row.name} [viewer]: control is visibly enabled`).toBeDefined()
    }
    await row.invoke(fixture)
    const calls = socket[row.command].mock.calls.length
    const expected = name === 'operator' ? 1 : 0
    expect(calls, `${row.name} [${name}]: expected ${String(row.command)} ${expected} time(s), got ${calls}`).toBe(expected)
  } finally { fixture.wrapper.destroy() }
}

afterEach(() => {
  vi.clearAllMocks(); cloudState.account = null; cloudState.activePrinterId = null; cloudState.printers = []; printerTransportBinding.remote = false
})

describe('Control authority matrix', () => {
  for (const row of rows) {
    for (const scenario of ['viewer', 'operator', 'disconnected'] as const) {
      it(`${row.name} — ${scenario}`, async () => runCase(row, scenario))
    }
    if (row.needsKlipper !== false) it(`${row.name} — Klipper not ready`, async () => runCase(row, 'klipper-not-ready'))
    if (row.confirm) {
      for (const change of ['printer', 'account', 'role'] as const) {
        it(`${row.name} — ${change} changes during confirmation`, async () => {
          const fixture = row.mount(); setCase(fixture, 'operator')
          fixture.confirm.mockImplementation(async () => {
            if (change === 'printer') cloudState.activePrinterId = 'oak'
            if (change === 'account') cloudState.account = { id: 'other' } as any
            if (change === 'role') cloudState.printers[0].role = 'viewer'
            return true
          })
          try {
            await row.invoke(fixture)
            expect(socket[row.command], `${row.name} [confirmation/${change}]: command escaped stale confirmation`).not.toHaveBeenCalled()
          } finally { fixture.wrapper.destroy() }
        })
      }
    }
  }
})

// The header's Pause and Stop print follow the same rule by role, as a person sees them: a viewer or a person with no role gets
// disabled buttons that send nothing; an operator and an owner are unchanged; a printer open on its own network is open to all on it.
describe('Control authority matrix: the Overview header Pause and Stop print (KAN-10406)', () => {
  const open = (fixture: Fixture, role: string | undefined | 'local') => {
    if (role === 'local') {
      fixture.store.state.config.apiUrl = 'http://hazel.local'
      return
    }
    fixture.store.state.config.apiUrl = 'https://muon-cloud.invalid'
    cloudState.activePrinterId = 'hazel'
    cloudState.printers = [{ id: 'hazel', name: 'Hazel', model: 'M1', version: 'test', linked_at: 0, last_seen: 0, online_since: null, online: true, role }] as never
    printerTransportBinding.remote = true
  }
  for (const [scenario, role, allowed] of [
    ['viewer', 'viewer', false],
    ['missing role', undefined, false],
    ['unknown role', 'random', false],
    ['operator', 'operator', true],
    ['owner (linked it, so the console says operator)', 'operator', true],
    ['local open printer', 'local', true]
  ] as const) {
    for (const state of ['printing', 'paused'] as const) {
      it(`pause or resume while ${state} — ${scenario}`, async () => {
        const f = overviewHeader(state)
        try {
          open(f, role)
          await Vue.nextTick()
          const button = f.wrapper.find('[data-tid="overview-pause"]')
          expect(button.text()).toContain(state === 'printing' ? 'Pause' : 'Resume')
          expect(button.attributes('disabled') === undefined, `${scenario}: button enabled`).toBe(allowed)
          ;(f.wrapper.vm as any).pauseOrResume()
          expect(socket.printerPrintPause.mock.calls.length + socket.printerPrintResume.mock.calls.length).toBe(allowed ? 1 : 0)
        } finally { f.wrapper.destroy() }
      })
    }

    it(`Stop print — ${scenario}`, async () => {
      const f = overviewHeader('printing')
      try {
        open(f, role)
        await Vue.nextTick()
        expect(f.wrapper.find('[data-tid="overview-stop"]').attributes('disabled') === undefined, `${scenario}: button enabled`).toBe(allowed)
        // Connected, only without the right: the reason is not "connect".
        expect(f.wrapper.find('[data-tid="overview-stop"]').attributes('title')).toBe(allowed ? undefined : 'You can watch this printer, not control it.')
        await (f.wrapper.vm as any).stopPrint()
        expect(socket.printerPrintCancel).toHaveBeenCalledTimes(allowed ? 1 : 0)
        expect(f.confirm).toHaveBeenCalledTimes(allowed ? 1 : 0)
      } finally { f.wrapper.destroy() }
    })
  }
})

// The printers page's card menu offers the same commands the dashboard allows (an allow-list: only operator or owner): a viewer, a member, a missing role or an unknown role watches, it does not pause or resume.
interface CardMenuRow { name: string; state: HomeCardMenuContext['state']; id: 'pause' | 'resume' }
const cardMenuRows: CardMenuRow[] = [
  { name: 'Printers card menu / pause', state: 'printing', id: 'pause' },
  { name: 'Printers card menu / resume', state: 'paused', id: 'resume' }
]

describe('Control authority matrix: printers card menu', () => {
  for (const row of cardMenuRows) {
    for (const scenario of ['viewer', 'member', 'operator', 'owner', 'undefined', 'unknown'] as const) {
      it(`${row.name} — ${scenario}`, () => {
        const role = scenario === 'undefined' ? undefined : scenario === 'unknown' ? 'random' : scenario
        cloudState.printers = [{ id: 'hazel', name: 'Hazel', model: 'M1', version: 'test', linked_at: 0, last_seen: 0, online_since: null, online: true, role, shared: true } as any]
        const ids = homeCardMenuRows({ kind: 'shared', state: row.state, signedIn: true, controlBlocked: cloudControlBlocked(cloudState.printers[0]) }).map(r => r.id)
        const allowed = scenario === 'operator' || scenario === 'owner'
        expect(ids.includes(row.id), `${row.name} [${scenario}]: ${row.id} ${allowed ? 'must be offered' : 'must be hidden'}`).toBe(allowed)
      })
    }
  }
})

describe('Control authority matrix: remaining print pause and resume paths (KAN-10026)', () => {
  for (const role of ['viewer', undefined]) {
    for (const [state, action, method] of [['printing', 'pause', 'pausePrint'], ['paused', 'resume', 'resumePrint']] as const) {
      const scenario = role ?? 'missing role'
      it(`Shift+P / ${action} — ${scenario}`, async () => {
        const result = await pressShiftP(activePrintTile(state, role))
        expect(result[action]).not.toHaveBeenCalled()
      })

      it(`Printing now / ${action} — ${scenario}`, async () => {
        const wrapper = await mountPrintingNow(activePrintTile(state, role), false)
        try {
          const command = vi.spyOn(wrapper.vm, method).mockImplementation(() => {})
          wrapper.findComponent({ name: 'PrintingNowCard' }).vm.$emit(action)
          expect(command).not.toHaveBeenCalled()
        } finally {
          wrapper.destroy()
        }
      })

      it(`HomeCard activate / ${action} — ${scenario}`, async () => {
        const { homeCardActions } = await import('@/components/printers/HomeCard.vue')
        const control = vi.fn()
        const tile = activePrintTile(state, role)
        await homeCardActions.activate({ control } as unknown as Parameters<typeof homeCardActions.activate>[0], tile, { id: action })
        expect(control).not.toHaveBeenCalled()
      })
    }
  }
})

// The flag-off tile card's own Pause/Resume button follows the same allow-list as the menu (KAN-10019): hidden for a viewer, a missing role or an unknown role.
describe('Control authority matrix: printers tile card Pause/Resume (flag off)', () => {
  for (const state of ['printing', 'paused'] as const) {
    for (const scenario of ['viewer', 'operator', 'owner', 'undefined', 'unknown'] as const) {
      it(`Printers tile card / ${state === 'printing' ? 'pause' : 'resume'} — ${scenario}`, () => {
        const role = scenario === 'undefined' ? undefined : scenario === 'unknown' ? 'random' : scenario
        const cloud = { id: 'hazel', name: 'Hazel', role } as any
        const w = shallowMount(PrinterTileCard, {
          propsData: { tile: { key: 'cloud:hazel', name: 'Hazel', state, label: state, detail: '', entry: { cloud } } as never },
          stubs: { 'v-menu': true, 'v-list': true, 'v-list-item': true, 'v-list-item-title': true }
        })
        expect(w.find('[data-tid="card-action-primary"]').exists(), `${state} [${scenario}]`).toBe(scenario === 'operator' || scenario === 'owner')
      })
    }
  }
})

describe('Emergency stop for anyone with access, on every route (KAN-12440)', () => {
  const store = (connected: boolean) => ({
    state: { config: { apiUrl: 'https://muon-cloud.invalid' } },
    getters: { 'socket/getConnectionState': connected, 'socket/getApiConnected': connected, 'auth/getAuthenticated': connected, 'printer/getKlippyReady': connected }
  })

  afterEach(() => {
    printerTransportBinding.remote = false
    cloudState.printers = []
    cloudState.activePrinterId = null
  })

  for (const role of ['viewer', 'operator', 'owner', 'support']) {
    it(`${role} may stop a printer whatever the route, connected or not`, () => {
      printerTransportBinding.remote = true
      cloudState.activePrinterId = 'oak'
      cloudState.printers = [{ id: 'oak', name: 'Oak', role }] as never
      // The route (relay, direct WAN, Bluetooth, hotspot, .local, LAN) and nearby_estop are not inputs.
      // Nor is a lost connection: the stop then goes every other way there is (KAN-12607).
      for (const connected of [true, false]) {
        socket.printerEmergencyStop.mockClear()
        useStopRoutes({ connected: () => ({ id: 'oak' }), pagePrinter: () => undefined, whoIsAt: async () => ({ who: 'this' }), ways: () => [] })
        const w = shallowMount({ extends: StateMixin, render: (h: any) => h('div') } as never, { mocks: { $store: store(connected) } })
        ;(w.vm as unknown as StateMixin).emergencyStop()
        expect(socket.printerEmergencyStop, `connected ${connected}`).toHaveBeenCalledOnce()
        useStopRoutes(null)
        w.destroy()
      }
    })
  }
})

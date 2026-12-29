import Vue from 'vue'
import { shallowMount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ControlMacros from '../ControlMacros.vue'
import { getters } from '@/store/macros/getters'
import { httpClientActions } from '@/api/httpClientActions'
import { fresh } from '@/services/print-start/__tests__/fresh'
import { notePrintInterrupted } from '@/services/print-start/interrupt'
import { clearHeld } from '@/services/control/hand-queue'
import { EventBus } from '@/eventBus'
import { headStatus, releaseHandMove, scriptsInFlight } from '@/services/control/safe-move'
import BedMeshCard from '@/components/widgets/bedmesh/BedMeshCard.vue'
import { clearPending, partsGate } from '@/services/setup-anim/gate'
import { panelStore, panelStubs, waits } from './panel-fixture'

// KAN-13141: what moves the head or the plate makes the same checks, whichever button it is.
const send = vi.hoisted(() => vi.fn())
vi.mock('@/api/socketActions', () => ({ SocketActions: { printerGcodeScript: send, serverFilesListRoot: vi.fn() } }))
vi.mock('@/services/printer-pages', () => ({ activeSlug: () => 'mock', isForeignSlug: () => false, knownPrinters: () => [], printerHomePath: () => '/' }))
vi.mock('@/services/muon-cloud/directory', () => ({ savedName: () => 'Printer' }))
vi.mock('@/services/slicer-bridge/slicerUrl', () => ({ slicerPresence: { state: 'absent' } }))

let store: ReturnType<typeof panelStore>
let mounted: Array<{ destroy: () => void }> = []

const mount = (component: any, computed: Record<string, () => unknown> = {}) => {
  const w = shallowMount(component, {
    computed,
    mocks: { $store: store, $waits: { ...waits, onMeshCalibrate: 'mesh' }, $route: { params: { printer: 'mock' }, fullPath: '/mock', meta: {} }, $vuetify: { breakpoint: {} }, $t: (k: string) => k, $filters: {} },
    stubs: { ...panelStubs, 'v-dialog': true }
  } as any)
  mounted.push(w)
  return w.vm as any
}
const lacks = (home_z: string[], home_xy: string[]) => Vue.set(store.state.printer.printer, 'm1_machine', { missing: { home_z, home_xy } })

const MACROS: Record<string, string> = { CENTER: 'G28 X Y STOW=0\nG1 X100 Y80 F7800', CLEAN_NOZZLE: 'G1 X10 Y170 F6000', LED_MODE: 'SET_LED LED=strip' }

beforeEach(() => {
  store = panelStore()
  store.state.config.uiSettings.general.enableKeyboardShortcuts = true
  for (const [name, gcode] of Object.entries(MACROS)) Vue.set(store.state.printer.printer.configfile.settings, `gcode_macro ${name.toLowerCase()}`, { gcode })
  const macros = Object.keys(MACROS).map(name => ({ name: name.toLowerCase(), visible: true }))
  Object.assign(store.getters, { 'config/getDisplayName': 'Printer', 'macros/getMacros': macros, 'macros/getVisibleMacros': [{ id: 'main', name: null, macros }], 'files/getRootFiles': () => [] })
})

afterEach(() => {
  mounted.forEach(w => w.destroy())
  mounted = []
  headStatus.fresh = false
  clearPending()
  send.mockReset()
})

describe('a macro that moves', () => {
  it('runs on an idle printer, from the Macros panel', () => {
    const panel = mount(ControlMacros)
    panel.run(panel.arrangedMacros.find((m: { name: string }) => m.name === 'CENTER'))
    expect(send.mock.calls.map(c => c[0])).toEqual(['CENTER'])
  })

  it.each(['CENTER', 'CLEAN_NOZZLE'])('%s waits while the printer is busy; one that moves nothing does not', name => {
    const panel = mount(ControlMacros)
    store.getters['printer/getPrinterState'] = 'busy'
    panel.run(panel.arrangedMacros.find((m: { name: string }) => m.name === name))
    expect(send).not.toHaveBeenCalled()
    panel.run(panel.arrangedMacros.find((m: { name: string }) => m.name === 'LED_MODE'))
    expect(send.mock.calls.map(c => c[0])).toEqual(['LED_MODE'])
  })

  it('with a part missing, the pop-up asks for it and nothing is sent', () => {
    lacks(['column_absent'], ['column_absent'])
    const panel = mount(ControlMacros)
    panel.run(panel.arrangedMacros.find((m: { name: string }) => m.name === 'CENTER'))
    expect(partsGate.pending?.action).toBe('home_xy')
    expect(partsGate.pending?.label).toBe('Center')
    expect(send).not.toHaveBeenCalled()
  })

  it.each(['busy', 'loading', 'parts'])('keeps hidden and print-start macros out of the palette for %s', condition => {
    for (const macro of store.getters['macros/getMacros']) macro.visible = macro.name === 'led_mode'
    store.getters['macros/getMacros'].push({ name: 'indirect', visible: true })
    Vue.set(store.state.printer.printer.configfile.settings, 'gcode_macro indirect', { gcode: 'M23 file.gcode' })
    if (condition === 'parts') lacks(['plate_absent'], ['toolhead_disconnected'])
    else store.getters['printer/getPrinterState'] = condition
    const categories = (getters.getVisibleMacros as any)({ categories: [] }, { getMacrosByCategory: () => store.getters['macros/getMacros'] }, store.state, store.getters)
    expect(categories[0].macros.map((m: any) => m.name)).toEqual(['led_mode'])
  })

  it.each(['moveBy', 'moveByXY', 'moveTo'])('%s waits for the missing toolhead', method => {
    const panel = mount(ControlMacros)
    headStatus.fresh = true
    lacks(['toolhead_disconnected'], ['toolhead_disconnected'])
    if (method === 'moveBy') panel.moveBy('X', 1)
    else if (method === 'moveByXY') panel.moveByXY(1, 1)
    else panel.moveTo({ X: 10 })
    expect(send).not.toHaveBeenCalled()
    expect(partsGate.pending?.action).toBe('home_xy')
  })
})

describe('the mesh tile', () => {
  const tile = () => mount(BedMeshCard, { hasMeshLoaded: () => false, canCopyImage: () => false, isMobileViewport: () => false, allHomed: () => true })

  it('measures for somebody who controls the printer, and sends nothing for a viewer', () => {
    tile().calibrate()
    expect(send).toHaveBeenCalledTimes(1)
    store.getters['auth/getAuthenticated'] = false
    tile().calibrate()
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('waits for the plate', () => {
    lacks(['plate_absent'], [])
    tile().calibrate()
    expect(send).not.toHaveBeenCalled()
    expect(partsGate.pending?.action).toBe('home')
  })
})

it('checks the plate before an idle Z adjustment', () => {
  const panel = mount(ControlMacros)
  lacks(['plate_absent'], [])
  panel.adjustZ(0.1)
  expect(send).not.toHaveBeenCalled()
})

it('recognises a nested movement even with a cycle in the macro definitions', () => {
  const settings = store.state.printer.printer.configfile.settings
  Vue.set(settings, 'gcode_macro first', { gcode: 'SECOND' })
  Vue.set(settings, 'gcode_macro second', { gcode: 'FIRST\nG28' })
  const panel = mount(ControlMacros)
  lacks(['plate_absent'], [])
  panel.run(panel.arrangedMacros.find((m: { name: string }) => m.name === 'FIRST'))
  expect(send).not.toHaveBeenCalled()
  expect(partsGate.pending?.action).toBe('home')
})

it('reserves print starters for the checked print path', () => {
  const settings = store.state.printer.printer.configfile.settings
  Vue.set(settings, 'gcode_macro custom', { gcode: 'SDCARD_PRINT_FILE FILENAME=test.gcode' })
  const panel = mount(ControlMacros)
  expect(panel.arrangedMacros.map((m: { name: string }) => m.name)).not.toContain('CUSTOM')
  panel.run({ name: 'CUSTOM', params: [] })
  expect(send).not.toHaveBeenCalled()
})

describe('M3 and M7 Home and moves', () => {
  const machine = () => ({ activity: 'idle', missing: { home_xy: [] as string[], home_z: [] as string[] } })
  function reply (m1_machine: unknown = machine()) {
    const answer = fresh()
    Object.assign(answer.data.result.status, { m1_machine })
    return answer
  }
  const tick = () => vi.advanceTimersByTimeAsync(0)
  const actions: Array<[string, (vm: any) => void]> = [
    ['Home', vm => vm.home()],
    ['Home XY', vm => vm.home('XY')],
    ['Home Z', vm => vm.home('Z')],
    ['jog', vm => vm.moveBy('X', 1)],
    ['diagonal', vm => vm.moveByXY(1, 2)],
    ['Go to', vm => vm.moveTo({ Z: 14 })],
    ['idle Z', vm => vm.adjustZ(0.1)],
    ['macro', vm => vm.run(vm.arrangedMacros.find((m: any) => m.name === 'CENTER'))]
  ]

  beforeEach(() => {
    vi.useFakeTimers()
    headStatus.fresh = true
    Vue.set(store.state.printer.printer.gcode_move, 'gcode_position', [100, 87, 12.4])
    vi.spyOn(EventBus, '$emit')
  })
  afterEach(() => {
    scriptsInFlight.count = 0
    releaseHandMove()
    clearHeld()
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it.each(actions)('M3 keeps live %s if the printer only reports print', (name, act) => {
    Vue.set(store.state.printer.printer, 'm1_machine', { missing: { print: ['filament_absent'] } })
    const read = vi.spyOn(httpClientActions, 'get')
    act(mount(ControlMacros))
    expect(send).toHaveBeenCalledOnce()
    expect(read).not.toHaveBeenCalled()
    expect(partsGate.pending).toBeNull()
  })

  it.each(actions)('M7 reads before %s and sends once', async (name, act) => {
    Vue.set(store.state.printer.printer, 'm1_machine', machine())
    const read = vi.spyOn(httpClientActions, 'get').mockResolvedValue(reply() as never)
    act(mount(ControlMacros))
    expect(send).not.toHaveBeenCalled()
    expect(read).toHaveBeenCalledWith(expect.stringContaining('m1_machine=missing'), expect.objectContaining({ timeout: 3000 }))
    await tick()
    expect(send).toHaveBeenCalledOnce()
  })

  it.each(actions)('M7 explains a failed %s read', async (name, act) => {
    Vue.set(store.state.printer.printer, 'm1_machine', machine())
    vi.spyOn(httpClientActions, 'get').mockRejectedValue(new Error('offline'))
    act(mount(ControlMacros))
    await tick()
    expect(send).not.toHaveBeenCalled()
    expect(EventBus.$emit).toHaveBeenCalledWith(expect.stringMatching(/check|read/i), expect.anything())
  })

  it.each([
    { pause_resume: 'paused' },
    { idle_timeout: { state: 1 } },
    { idle_timeout: 'Printing' },
    { m1_machine: { ...machine(), ready: { home_z: 'false' } } },
    { m1_machine: { ...machine(), activity: 1 } }
  ])('M7 refuses an unreadable final status %j with a reason', async fields => {
    Vue.set(store.state.printer.printer, 'm1_machine', machine())
    const answer = reply()
    Object.assign(answer.data.result.status, fields)
    vi.spyOn(httpClientActions, 'get').mockResolvedValue(answer as never)
    await mount(ControlMacros).home()
    expect(send).not.toHaveBeenCalled()
    expect(EventBus.$emit).toHaveBeenCalledWith(expect.stringMatching(/read|check/i), expect.anything())
  })

  it.each(['busy', 'paused', 'part', 'missing key', 'malformed', 'lost', 'stop', 'page', 'switch', 'flight', 'late', 'timeout', 'destroyed'])('M7 drops a Home on %s during a read', async reason => {
    const m = machine()
    Vue.set(store.state.printer.printer, 'm1_machine', m)
    const panel = mount(ControlMacros)
    const next = machine()
    let finish!: () => void
    const answer = new Promise(resolve => { finish = () => resolve(reply(next)) })
    vi.spyOn(httpClientActions, 'get').mockReturnValue(answer as never)
    panel.home()
    if (reason === 'busy' || reason === 'paused') next.activity = reason
    if (reason === 'part') next.missing.home_z = ['plate_absent']
    if (reason === 'missing key') Reflect.deleteProperty(next.missing, 'home_z')
    if (reason === 'malformed') Object.assign(next.missing, { home_xy: 'unknown' })
    if (reason === 'lost') store.getters['socket/getConnectionState'] = false
    if (reason === 'stop') notePrintInterrupted()
    if (reason === 'page') panel.$route.fullPath = '/elsewhere'
    if (reason === 'switch') store.state.config.apiUrl = 'changed'
    if (reason === 'flight') scriptsInFlight.count = 1
    if (reason === 'late') vi.setSystemTime(Date.now() + 3001)
    if (reason === 'timeout') await vi.advanceTimersByTimeAsync(3001)
    if (reason === 'destroyed') panel.$destroy()
    finish()
    await tick()
    scriptsInFlight.count = 0
    await vi.advanceTimersByTimeAsync(4000)
    expect(send).not.toHaveBeenCalled()
    if (reason === 'flight') expect(EventBus.$emit).toHaveBeenCalledWith(expect.stringMatching(/finish|in flight/i), expect.anything())
  })

  it.each([['load_cell_fault', /load cell/i], ['column_reading', /checking|reading/i], ['plate_unknown', /checking|reading/i]] as const)('names %s instead of swallowing Home', (code, why) => {
    lacks([code], [])
    mount(ControlMacros).home()
    expect(send).not.toHaveBeenCalled()
    expect(EventBus.$emit).toHaveBeenCalledWith(expect.stringMatching(why), expect.anything())
  })

  it('leaves the layer nudge to the printer while printing', () => {
    lacks(['column_reading'], [])
    store.getters['printer/getPrinterState'] = 'printing'
    mount(ControlMacros).adjustZ(-0.01)
    expect(send.mock.calls.map(c => c[0])).toEqual(['SET_GCODE_OFFSET Z_ADJUST=-0.01 MOVE=1'])
    expect(partsGate.pending).toBeNull()
  })
})

it.each(['printing', 'busy', 'loading', 'parts'])('keeps dashboard macros visible with %s and guards the send instead', condition => {
  if (condition === 'parts') lacks(['plate_absent'], ['toolhead_disconnected'])
  else store.getters['printer/getPrinterState'] = condition
  const categories = (getters.getVisibleMacros as any)({ categories: [] }, { getMacrosByCategory: () => store.getters['macros/getMacros'] }, store.state, store.getters)
  expect(categories[0].macros.map((m: any) => m.name)).toEqual(['center', 'clean_nozzle', 'led_mode'])
  const vm = mount(ControlMacros)
  vm.run(vm.arrangedMacros.find((m: any) => m.name === 'CENTER'))
  expect(send).not.toHaveBeenCalled()
  if (condition === 'parts') expect(partsGate.pending?.action).toBe('home_xy')
})

describe('the same hand press through every wait', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    headStatus.fresh = true
    vi.spyOn(EventBus, '$emit')
  })
  afterEach(() => {
    scriptsInFlight.count = 0
    releaseHandMove()
    clearHeld()
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it.each(['home', 'step', 'place'])('includes time waiting for another script before the %s read', async kind => {
    lacks([], [])
    const vm = mount(ControlMacros)
    const answer = fresh()
    Object.assign(answer.data.result.status, { m1_machine: store.state.printer.printer.m1_machine })
    let finish!: () => void
    const late = new Promise(resolve => { finish = () => resolve(answer) })
    const read = vi.spyOn(httpClientActions, 'get').mockReturnValue(late as never)
    scriptsInFlight.count = 1
    if (kind === 'home') vm.home()
    else if (kind === 'step') vm.moveBy('X', 1)
    else vm.moveTo({ X: 110 })
    await vi.advanceTimersByTimeAsync(2100)
    scriptsInFlight.count = 0
    await vi.advanceTimersByTimeAsync(100)
    expect(read).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(801)
    finish()
    await vi.advanceTimersByTimeAsync(0)
    expect(send).not.toHaveBeenCalled()
    expect(EventBus.$emit).toHaveBeenCalledWith(expect.stringMatching(/too long/i), expect.anything())
  })

  it('explains a move in flight on the new press instead of saving the answer for later', async () => {
    const { answerParts } = await import('@/services/setup-anim/gate')
    lacks(['plate_absent'], [])
    const vm = mount(ControlMacros)
    vm.home()
    const question = partsGate.pending!
    expect(question?.action).toBe('home')
    scriptsInFlight.count = 1
    lacks([], [])
    answerParts(question, () => false)
    scriptsInFlight.count = 0
    await vi.advanceTimersByTimeAsync(4000)
    expect(send).not.toHaveBeenCalled()
    expect(EventBus.$emit).toHaveBeenCalledWith(expect.stringMatching(/finish|in flight/i), expect.anything())
  })
})

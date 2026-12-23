import Vue from 'vue'
import { shallowMount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ControlMacros from '../ControlMacros.vue'
import CommandBar from '@/components/layout/CommandBar.vue'
import BedMeshCard from '@/components/widgets/bedmesh/BedMeshCard.vue'
import { clearPending, partsGate } from '@/services/setup-anim/gate'
import { panelStore, panelStubs, waits } from './panel-fixture'

// KAN-13141: what moves the head or the plate makes the same checks, whichever button it is.
const send = vi.hoisted(() => vi.fn())
vi.mock('@/api/socketActions', () => ({ SocketActions: { printerGcodeScript: send, serverFilesListRoot: vi.fn() } }))
vi.mock('@/services/printer-pages', () => ({ activeSlug: () => 'hazel-1234', isForeignSlug: () => false, knownPrinters: () => [], printerHomePath: () => '/' }))
vi.mock('@/services/muon-cloud/directory', () => ({ savedName: () => 'Hazel' }))
vi.mock('@/services/slicer-bridge/slicerUrl', () => ({ slicerPresence: { state: 'absent' } }))

let store: ReturnType<typeof panelStore>
let mounted: Array<{ destroy: () => void }> = []

const mount = (component: any, computed: Record<string, () => unknown> = {}) => {
  const w = shallowMount(component, {
    computed,
    mocks: { $store: store, $waits: { ...waits, onMeshCalibrate: 'mesh' }, $route: { params: { printer: 'hazel-1234' }, fullPath: '/hazel-1234', meta: {} }, $vuetify: { breakpoint: {} }, $t: (k: string) => k, $filters: {} },
    stubs: { ...panelStubs, 'v-dialog': true }
  } as any)
  mounted.push(w)
  return w.vm as any
}
const bar = () => mount(CommandBar, { isMobileViewport: () => false, sectionContext: () => ({ foreign: false, camera: null }), results: () => [] })
const offered = (vm: any, name: string) => vm.macroCommands.find((c: { id: string }) => c.id === `macro-${name}`)
const lacks = (home_z: string[], home_xy: string[]) => Vue.set(store.state.printer.printer, 'm1_machine', { missing: { home_z, home_xy } })

const MACROS: Record<string, string> = { CENTER: 'G28 X Y STOW=0\nG1 X100 Y80 F7800', CLEAN_NOZZLE: 'G1 X10 Y170 F6000', LED_MODE: 'SET_LED LED=strip' }

beforeEach(() => {
  store = panelStore()
  store.state.config.uiSettings.general.enableKeyboardShortcuts = true
  for (const [name, gcode] of Object.entries(MACROS)) Vue.set(store.state.printer.printer.configfile.settings, `gcode_macro ${name.toLowerCase()}`, { gcode })
  const macros = Object.keys(MACROS).map(name => ({ name: name.toLowerCase(), visible: true }))
  Object.assign(store.getters, { 'config/getDisplayName': 'Hazel', 'macros/getMacros': macros, 'macros/getVisibleMacros': [{ id: 'main', name: null, macros }], 'files/getRootFiles': () => [] })
})

afterEach(() => {
  mounted.forEach(w => w.destroy())
  mounted = []
  clearPending()
  send.mockReset()
})

describe('a macro that moves', () => {
  it('runs on an idle printer, from the Macros panel and the command bar', () => {
    const panel = mount(ControlMacros)
    panel.run(panel.arrangedMacros.find((m: { name: string }) => m.name === 'CENTER'))
    offered(bar(), 'center').run()
    expect(send.mock.calls.map(c => c[0])).toEqual(['CENTER', 'CENTER'])
  })

  it.each(['CENTER', 'CLEAN_NOZZLE'])('%s waits while the printer is busy; one that moves nothing does not', name => {
    const panel = mount(ControlMacros)
    const commands = bar()
    const before = offered(commands, name.toLowerCase())
    store.getters['printer/getPrinterState'] = 'busy'
    panel.run(panel.arrangedMacros.find((m: { name: string }) => m.name === name))
    expect(offered(commands, name.toLowerCase())).toBeUndefined()
    before.run()
    expect(send).not.toHaveBeenCalled()
    panel.run(panel.arrangedMacros.find((m: { name: string }) => m.name === 'LED_MODE'))
    offered(commands, 'led_mode').run()
    expect(send.mock.calls.map(c => c[0])).toEqual(['LED_MODE', 'LED_MODE'])
  })

  it('with a part missing, the pop-up asks for it and nothing is sent', () => {
    lacks(['column_absent'], ['column_absent'])
    const panel = mount(ControlMacros)
    panel.run(panel.arrangedMacros.find((m: { name: string }) => m.name === 'CENTER'))
    expect(partsGate.pending?.action).toBe('home_xy')
    clearPending()
    offered(bar(), 'center').run()
    expect(partsGate.pending?.action).toBe('home_xy')
    expect(send).not.toHaveBeenCalled()
    // Fitted: the pop-up asks about this macro, and only its button goes on.
    expect(partsGate.pending!.ask).toEqual({ line: 'Run “Center” now? Keep hands clear.', button: 'Run it' })
    lacks([], [])
    partsGate.pending!.proceed()
    expect(send.mock.calls.map(c => c[0])).toEqual(['CENTER'])
  })

  it('across the bed only, it does not ask for the plate', () => {
    lacks(['plate_absent'], [])
    offered(bar(), 'center').run()
    expect(send.mock.calls.map(c => c[0])).toEqual(['CENTER'])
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
})

it('typed G-code in the command bar stays free while a print is paused, and says so', async () => {
  const commands = bar()
  await commands.$nextTick()
  commands.query = '>G28'
  expect(commands.gcodeCommands[0].hint).toBe('Hazel')
  store.getters['printer/getPrinterState'] = 'paused'
  expect(commands.gcodeCommands[0].hint).toBe('A print is paused. This runs at once.')
  await commands.gcodeCommands[0].run()
  expect(send.mock.calls.map(c => c[0])).toEqual(['G28'])
})

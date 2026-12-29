import Vue from 'vue'
import { shallowMount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ControlMacros from '../ControlMacros.vue'
import { getters } from '@/store/macros/getters'
import { headStatus } from '@/services/control/safe-move'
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

  it.each(['busy', 'loading', 'parts'])('leaves moving macros out of the palette for %s', condition => {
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

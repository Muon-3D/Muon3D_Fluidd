import Vue from 'vue'
import { shallowMount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import SpoolSelectionDialog from '@/components/widgets/spoolman/SpoolSelectionDialog.vue'

const socket = vi.hoisted(() => ({ printerGcodeScript: vi.fn().mockResolvedValue(undefined), serverSpoolmanPostSpoolId: vi.fn() }))
vi.mock('@/api/socketActions', () => ({ SocketActions: socket }))
vi.mock('@/services/printer-pages', () => ({ activeSlug: () => 'mock', printerHomePath: () => '/' }))
vi.mock('@/services/muon-access/api', () => ({ currentPrinterAccess: () => ({ capabilities: vi.fn().mockResolvedValue({}) }) }))
vi.mock('@/services/dev-mode/state', () => ({ devModeState: { enabled: null }, refreshDevMode: vi.fn().mockResolvedValue(false) }))

function store (muonGuard: any, components: string[] = ['muon_access']) {
  const printer = Vue.observable<any>({
    toolhead: { position: [10, 10, 10, 0], max_accel: 1000, extruder: 'extruder', homed_axes: 'xyz' },
    gcode_move: { absolute_coordinates: true, gcode_position: [10, 10, 10, 0] },
    ...(muonGuard === undefined ? {} : { muon_guard: muonGuard })
  })
  return {
    state: {
      printer: { printer },
      config: { uiSettings: { general: { defaultToolheadXYSpeed: 130, defaultToolheadZSpeed: 10, axis: { x: {}, y: {}, z: {} }, forceMoveToggleWarning: false }, toolhead: { forceMove: true }, spoolman: {} } },
      spoolman: { dialog: { targetMacro: 'T0', filename: '' } }
    },
    getters: {
      'printer/getKlippyReady': true,
      'printer/getPrinterState': 'ready',
      'printer/getPrinterSettings': () => 100,
      'printer/getExtruders': [{ key: 'extruder', name: 'E0' }, { key: 'extruder1', name: 'E1' }],
      'printer/getPrinterConfig': () => ({}),
      'server/isMuonPrinter': components.some(c => c.startsWith('muon_')),
      'server/componentSupport': (c: string) => components.includes(c),
      'wait/hasWait': () => false,
      'macros/getMacroByName': () => undefined
    } as Record<string, any>,
    dispatch: vi.fn(),
    commit: vi.fn()
  }
}

const mocks = (s: any) => ({ $store: s, $waits: {}, $t: (k: string) => k, $tc: (k: string) => k, $vuetify: { breakpoint: {} } })

afterEach(() => { vi.clearAllMocks() })

describe('the spool picker, for a macro', () => {
  it('is locked outside dev mode, and sends nothing', async () => {
    const off = shallowMount(SpoolSelectionDialog, { mocks: mocks(store({ dev_mode: false })), render: (h: any) => h('div') } as any)
    expect((off.vm as any).macroSelectLocked).toBe(true)
    await (off.vm as any).handleSelectSpool()
    expect(socket.printerGcodeScript).not.toHaveBeenCalled()
  })

  it('sends its variables in dev mode', async () => {
    const on = shallowMount(SpoolSelectionDialog, { mocks: { ...mocks(store({ dev_mode: true })), $confirm: vi.fn().mockResolvedValue(true) }, render: (h: any) => h('div') } as any)
    expect((on.vm as any).macroSelectLocked).toBe(false)
    await (on.vm as any).handleSelectSpool()
    expect(socket.printerGcodeScript.mock.calls[0][0]).toContain('SET_GCODE_VARIABLE MACRO=T0')
  })
})

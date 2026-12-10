import Vue from 'vue'
import { mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import ProbeCard from '../ProbeCard.vue'
import { panelStore, panelStubs, waits } from '@/components/control/__tests__/panel-fixture'

const socket = vi.hoisted(() => ({ printerGcodeScript: vi.fn(), printerQueryEndstops: vi.fn() }))
vi.mock('@/api/socketActions', () => ({ SocketActions: socket }))
vi.mock('@/services/printer-pages', () => ({ activeSlug: () => 'mock' }))
const bus = vi.hoisted(() => ({ $emit: vi.fn() }))
vi.mock('@/eventBus', () => ({ EventBus: bus }))

const M1_BED_MESH = { no_go_region_1_min: [75, 0], no_go_region_1_max: [125, 34], no_go_boundary_tolerance: 10, no_go_traverse_z: 6 }

/** ProbeCard on a printer whose head is at real Z `toolZ`, G-code Z `gcodeZ`. */
function show ({ toolZ = 1, gcodeZ = toolZ, homed = true, head = [20, 150] as [number, number], muon = true as boolean | null | undefined, settings = { printer: {}, bed_mesh: M1_BED_MESH } as Record<string, unknown> } = {}) {
  const store = panelStore()
  store.getters['printer/getHomedAxes'] = () => homed
  Vue.set(store.state.printer.printer, 'gcode', { commands: { PROBE_ACCURACY: {} } })
  store.getters['server/componentSupport'] = () => false
  store.getters['server/isMuonPrinter'] = muon
  store.getters['printer/getProbe'] = { name: 'probe', last_query: false }
  store.getters['printer/getPrinterSettings'] = () => ({ z_offset: 0 })
  const p = store.state.printer.printer
  p.toolhead.position = [head[0], head[1], toolZ, 0]
  Vue.set(p.gcode_move, 'gcode_position', [head[0], head[1], gcodeZ, 0])
  p.configfile.settings = settings
  p.bed_mesh = { profile_name: '' }
  const wrapper = mount(ProbeCard, {
    mocks: { $store: store, $waits: { ...waits, onProbeAccuracy: 'accuracy', onQueryProbe: 'query' }, $confirm: vi.fn().mockResolvedValue(true), $route: { params: { printer: 'mock' } } },
    computed: { isMobileViewport: () => false },
    stubs: { ...panelStubs, 'router-link': { template: '<a><slot /></a>' } }
  })
  return { wrapper, vm: wrapper.vm as any }
}

const script = () => socket.printerGcodeScript.mock.calls.map(c => c[0] as string)[0] ?? ''

afterEach(() => { vi.clearAllMocks() })

it('lifts to the crossing height, in G-code Z, when the head is low', async () => {
  // Real 1.0, G-code 1.3: real 6 is G-code 6.3.
  const s = show({ toolZ: 1, gcodeZ: 1.3 })
  await s.vm.checkAccuracy()
  expect(script().split('\n')).toEqual(['G90', 'G1 Z6.3 F600', expect.stringMatching(/^G1 X\d+ Y\d+ F6000$/), 'PROBE_ACCURACY'])
  s.wrapper.destroy()
})

it('never lowers the head: no lift when it is already high', async () => {
  const s = show({ toolZ: 50 })
  await s.vm.checkAccuracy()
  expect(script()).not.toMatch(/G1 Z/)
  expect(script()).toMatch(/PROBE_ACCURACY$/)
  s.wrapper.destroy()
})

it('asks for a homed head first on a printer with no-go regions', async () => {
  const s = show({ homed: false })
  await s.vm.checkAccuracy()
  expect(socket.printerGcodeScript).not.toHaveBeenCalled()
  s.wrapper.destroy()
})

it('does nothing while the printer config has not loaded', async () => {
  const s = show({ settings: {} })
  await s.vm.checkAccuracy()
  expect(socket.printerGcodeScript).not.toHaveBeenCalled()
  expect(bus.$emit).toHaveBeenCalledWith(expect.stringContaining('could not be read'), { type: 'warning' })
  s.wrapper.destroy()
})

// KAN-9639: the probe move goes through the same keep-out planner as every hand move.
const OUTCROP_TEXT = /outcrop/
const withMesh = (min: number[], max: number[]) => ({ printer: {}, bed_mesh: { ...M1_BED_MESH, mesh_min: min, mesh_max: max } })
// Only the outlines apply on an M1 whose printer.cfg has no no_go keys.
const OUTLINES_ONLY = (min: number[], max: number[]) => ({ printer: {}, bed_mesh: { mesh_min: min, mesh_max: max } })

it('refuses a probe check whose target is in the outcrop, and sends nothing', async () => {
  const s = show({ settings: withMesh([100, 2], [110, 6]) })
  await s.vm.checkAccuracy()
  expect(socket.printerGcodeScript).not.toHaveBeenCalled()
  expect(bus.$emit).toHaveBeenCalledWith(expect.stringMatching(OUTCROP_TEXT), { type: 'warning' })
  s.wrapper.destroy()
})

it('refuses a probe check whose target is inside the outcrop margin', async () => {
  // The outcrop's edge near y 1 is x 137.2; the target (139, 1) is outside it but within the 2 mm margin.
  const s = show({ settings: OUTLINES_ONLY([138, 0], [140, 2]) })
  expect(s.vm.middle).toEqual([139, 1])
  await s.vm.checkAccuracy()
  expect(socket.printerGcodeScript).not.toHaveBeenCalled()
  expect(bus.$emit).toHaveBeenCalledWith(expect.stringMatching(OUTCROP_TEXT), { type: 'warning' })
  s.wrapper.destroy()
})

it('refuses a probe check whose path crosses the outcrop, and sends nothing', async () => {
  // Head right of the outcrop at y 5, target left of it at the same y: the straight path crosses it.
  const s = show({ head: [150, 5], toolZ: 50, settings: withMesh([60, 3], [70, 7]) })
  await s.vm.checkAccuracy()
  expect(socket.printerGcodeScript).not.toHaveBeenCalled()
  expect(bus.$emit).toHaveBeenCalledWith(expect.stringMatching(OUTCROP_TEXT), { type: 'warning' })
  s.wrapper.destroy()
})

it('refuses on an M1 with no no_go keys too: the outlines still apply', async () => {
  const s = show({ settings: OUTLINES_ONLY([100, 2], [110, 6]) })
  await s.vm.checkAccuracy()
  expect(socket.printerGcodeScript).not.toHaveBeenCalled()
  expect(bus.$emit).toHaveBeenCalledWith(expect.stringMatching(OUTCROP_TEXT), { type: 'warning' })
  s.wrapper.destroy()
})

it('sends the probe check when the target and path are clear', async () => {
  const s = show({ head: [20, 150], settings: withMesh([90, 60], [110, 100]) })
  await s.vm.checkAccuracy()
  expect(socket.printerGcodeScript).toHaveBeenCalledTimes(1)
  expect(script()).toMatch(/PROBE_ACCURACY$/)
  s.wrapper.destroy()
})

it('behaves as before on a printer with no regions and no outlines', async () => {
  const s = show({ muon: false, settings: { printer: {}, bed_mesh: { mesh_min: [100, 2], mesh_max: [110, 6] } } })
  await s.vm.checkAccuracy()
  expect(socket.printerGcodeScript).toHaveBeenCalledTimes(1)
  expect(script().split('\n')).toEqual(['G90', expect.stringMatching(/^G1 X\d+ Y\d+ F6000$/), 'PROBE_ACCURACY'])
  s.wrapper.destroy()
})

// KAN-9639 review follow-ups.
it('refuses, with a visible warning, when the head height is not a number', async () => {
  const s = show({ toolZ: Number.NaN })
  await s.vm.checkAccuracy()
  expect(socket.printerGcodeScript).not.toHaveBeenCalled()
  expect(bus.$emit).toHaveBeenCalledWith(expect.stringContaining('not known'), { type: 'warning' })
  s.wrapper.destroy()
})

it('refuses, with a visible warning, when the head X or Y is not a number', async () => {
  const s = show({ head: [Number.NaN, 150] })
  await s.vm.checkAccuracy()
  expect(socket.printerGcodeScript).not.toHaveBeenCalled()
  expect(bus.$emit).toHaveBeenCalledWith(expect.stringContaining('not known'), { type: 'warning' })
  s.wrapper.destroy()
})

it('refuses, with a visible warning, when the head position is missing', async () => {
  const s = show()
  s.vm.$store.state.printer.printer.toolhead.position = []
  await s.vm.checkAccuracy()
  expect(socket.printerGcodeScript).not.toHaveBeenCalled()
  expect(bus.$emit).toHaveBeenCalledWith(expect.stringContaining('not known'), { type: 'warning' })
  s.wrapper.destroy()
})

it.each([null, undefined])('treats an unknown printer type (%s) as an M1: the outcrop still refuses', async (muon) => {
  const s = show({ muon, settings: OUTLINES_ONLY([100, 2], [110, 6]) })
  await s.vm.checkAccuracy()
  expect(socket.printerGcodeScript).not.toHaveBeenCalled()
  expect(bus.$emit).toHaveBeenCalledWith(expect.stringMatching(OUTCROP_TEXT), { type: 'warning' })
  s.wrapper.destroy()
})

it('sends exactly the planned move: the lift and the middle come from the planner step, in G-code coordinates', async () => {
  // Head X/Y offset by (+3, -2) and Z by +0.3 between real and G-code: the real target (103, 88) is sent as G-code (100, 90).
  const s = show({ toolZ: 1, gcodeZ: 1.3, head: [20, 150], settings: withMesh([90, 80], [110, 100]) })
  const p = s.vm.$store.state.printer.printer
  Vue.set(p.gcode_move, 'gcode_position', [17, 152, 1.3, 0])
  await s.vm.checkAccuracy()
  expect(script().split('\n')).toEqual(['G90', 'G1 Z6.3 F600', 'G1 X100 Y90 F6000', 'PROBE_ACCURACY'])
  s.wrapper.destroy()
})

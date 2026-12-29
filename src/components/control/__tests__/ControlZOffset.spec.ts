import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import ControlZOffset from '../ControlZOffset.vue'
import { panelStore, panelStubs, waits } from './panel-fixture'
import { handMoveLock, headStatus, lockHandMove, scriptsInFlight } from '@/services/control/safe-move'

const socket = vi.hoisted(() => ({ printerGcodeScript: vi.fn() }))
vi.mock('@/api/socketActions', () => ({ SocketActions: socket }))
beforeEach(() => { headStatus.fresh = true; scriptsInFlight.count = 0 })
afterEach(() => { socket.printerGcodeScript.mockClear(); handMoveLock.target = null })

const M1_BED_MESH = { no_go_region_1_min: [75, 0], no_go_region_1_max: [125, 34], no_go_boundary_tolerance: 10, no_go_traverse_z: 6 }
const sent = () => socket.printerGcodeScript.mock.calls.map(c => c[0] as string)

function show (head: [number, number, number], state = 'ready') {
  const store = panelStore()
  const p = store.state.printer.printer
  p.toolhead.position = [...head, 0]
  p.gcode_move.gcode_position = [...head, 0]
  p.configfile.settings = { printer: {}, bed_mesh: M1_BED_MESH }
  store.getters['printer/getPrinterState'] = state
  const wrapper = mount(ControlZOffset, { mocks: { $store: store, $waits: waits, $route: { params: { printer: 'mock' } } }, stubs: panelStubs })
  return { store, wrapper }
}

it('refuses a minus nudge with the head idle low over the notch, and says why', async () => {
  const { wrapper } = show([100, 10, 2])
  const down = wrapper.find('[data-tid="zoffset--0.05"]')
  expect(down.attributes('disabled')).toBeDefined()
  ;(wrapper.vm as any).nudge(-0.05)
  expect(socket.printerGcodeScript).not.toHaveBeenCalled()
  expect(wrapper.find('[data-tid="zoffset-refusal"]').text()).toMatch(/over the bed notch/)
  await wrapper.find('[data-tid="zoffset-0.05"]').trigger('click')
  expect(sent()).toEqual(['SET_GCODE_OFFSET Z_ADJUST=+0.05 MOVE=1'])
  wrapper.destroy()
})

it('nudges down away from the notch, and live while printing', async () => {
  const away = show([160, 100, 0.2])
  await away.wrapper.find('[data-tid="zoffset--0.01"]').trigger('click')
  expect(sent()).toEqual(['SET_GCODE_OFFSET Z_ADJUST=-0.01 MOVE=1'])
  away.wrapper.destroy()
  socket.printerGcodeScript.mockClear()
  const printing = show([100, 10, 0.2], 'printing')
  await printing.wrapper.find('[data-tid="zoffset--0.01"]').trigger('click')
  expect(sent()).toEqual(['SET_GCODE_OFFSET Z_ADJUST=-0.01 MOVE=1'])
  printing.wrapper.destroy()
})

it('a nudge closer waits while a hand move is still on its way, with the toolhead Z not the G-code Z (KAN-1745)', async () => {
  const s = show([160, 100, 5])
  // A G-code Z offset in force: toolhead Z 5, G-code Z 4.8.
  s.store.state.printer.printer.gcode_move.gcode_position = [160, 100, 4.8, 0]
  lockHandMove([160, 100, 9.8], (s.wrapper.vm as any).panelTarget)
  await s.wrapper.find('[data-tid="zoffset--0.05"]').trigger('click')
  expect(socket.printerGcodeScript).not.toHaveBeenCalled()
  await s.wrapper.find('[data-tid="zoffset-0.05"]').trigger('click')
  expect(sent()).toEqual(['SET_GCODE_OFFSET Z_ADJUST=+0.05 MOVE=1'])
  handMoveLock.target = null
  socket.printerGcodeScript.mockClear()
  await s.wrapper.find('[data-tid="zoffset--0.05"]').trigger('click')
  expect(sent()).toEqual(['SET_GCODE_OFFSET Z_ADJUST=-0.05 MOVE=1'])
  s.wrapper.destroy()
})

it('counts a closer nudge from pointer down', async () => {
  vi.useFakeTimers()
  const { wrapper } = show([160, 100, 5])
  try {
    const button = wrapper.find('[data-tid="zoffset--0.05"]')
    await button.trigger('pointerdown')
    vi.advanceTimersByTime(3001)
    await button.trigger('click')
    expect(sent()).toEqual([])
  } finally {
    wrapper.destroy()
    vi.useRealTimers()
  }
})

it('rechecks the notch before sending the nudge after the read', async () => {
  const { default: Vue } = await import('vue')
  const { httpClientActions } = await import('@/api/httpClientActions')
  const { fresh } = await import('@/services/print-start/__tests__/fresh')
  const { store, wrapper } = show([160, 100, 2])
  const p = store.state.printer.printer
  const machine = { missing: { home_z: [] } }
  Vue.set(p, 'm1_machine', machine)
  const answer = fresh()
  Object.assign(answer.data.result.status, { m1_machine: machine })
  let finish!: () => void
  const response = new Promise(resolve => { finish = () => resolve(answer) })
  const read = vi.spyOn(httpClientActions, 'get').mockReturnValue(response as never)
  try {
    await wrapper.find('[data-tid="zoffset--0.05"]').trigger('click')
    expect(read).toHaveBeenCalledOnce()
    expect(sent()).toEqual([])
    p.toolhead.position = [100, 10, 2, 0]
    p.gcode_move.gcode_position = [100, 10, 2, 0]
    finish()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(sent()).toEqual([])
    expect(wrapper.find('[data-tid="zoffset-refusal"]').text()).toMatch(/notch/)
  } finally {
    read.mockRestore()
    wrapper.destroy()
  }
})

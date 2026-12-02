import Vue from 'vue'
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ControlMove from '../ControlMove.vue'
import ControlTrackpad from '../ControlTrackpad.vue'
import { panelStore, panelStubs, waits } from './panel-fixture'
import { handMoveLock, headStatus, scriptsInFlight } from '@/services/control/safe-move'
import { TRACKPAD_MODE_KEY } from '@/services/control/trackpad-mode'

const socket = vi.hoisted(() => ({ printerGcodeScript: vi.fn() }))
vi.mock('@/api/socketActions', () => ({ SocketActions: socket }))
const bus = vi.hoisted(() => ({ $emit: vi.fn() }))
vi.mock('@/eventBus', () => ({ EventBus: bus }))

const sent = () => socket.printerGcodeScript.mock.calls.map(c => c[0] as string)
const jogLines = () => sent().filter(s => s.startsWith('MUON_JOG'))

/** The Overview's Trackpad on a printer with (or without) Klipper's [muon_jog]. */
function show ({ jog = true, mode = 'live' } = {}) {
  localStorage.setItem(TRACKPAD_MODE_KEY, mode)
  const store = panelStore()
  const p = store.state.printer.printer
  p.toolhead.position = [100, 100, 10, 0]
  p.gcode_move.gcode_position = [100, 100, 10, 0]
  Vue.set(p, 'print_stats', { state: 'standby' })
  p.configfile.settings = jog ? { printer: {}, muon_jog: { max_ahead_xy: 15 } } : { printer: {} }
  Vue.set(p, 'muon_jog', jog ? { active: false, reason: '', sessions: 3, position: null } : undefined)
  store.getters['server/isMuonPrinter'] = true
  const wrapper = mount(ControlMove, { propsData: { trackpadOnly: true }, mocks: { $store: store, $waits: waits, $route: { params: { printer: 'mock' } }, $confirm: vi.fn() }, stubs: panelStubs })
  return { store, wrapper, vm: wrapper.vm as any, pad: wrapper.findComponent(ControlTrackpad) }
}

beforeEach(() => { headStatus.fresh = true; scriptsInFlight.count = 0; vi.useFakeTimers(); vi.setSystemTime(0) })
afterEach(() => { vi.useRealTimers(); socket.printerGcodeScript.mockClear(); bus.$emit.mockClear(); handMoveLock.target = null; localStorage.clear(); vi.restoreAllMocks() })

describe('Trackpad Live is a runtime check', () => {
  it('is offered on a printer with MUON_JOG, in the commands, the config or the status', () => {
    const s = show()
    expect(s.vm.liveAvailable).toBe(true)
    expect(s.vm.liveMoving).toBe(true)
    expect(s.wrapper.find('[data-tid="trackpad-live"]').attributes('disabled')).toBeUndefined()
    s.wrapper.destroy()

    const t = show({ jog: false })
    Vue.set(t.store.getters, 'printer/getAvailableCommands', { MUON_JOG: {} })
    return t.wrapper.vm.$nextTick().then(() => {
      expect(t.vm.liveAvailable).toBe(true)
      t.wrapper.destroy()
    })
  })

  it('stays off on an older printer, even with Live remembered: the drag is On release and sends nothing while down', () => {
    const s = show({ jog: false })
    expect(s.vm.liveAvailable).toBe(false)
    expect(s.vm.liveReason).toBe('Live moving arrives with a printer update')
    expect(s.vm.liveMoving).toBe(false)
    expect(s.wrapper.find('[data-tid="trackpad-live"]').attributes('disabled')).toBeDefined()
    s.pad.vm.$emit('drag-start', { x: 110, y: 100 })
    s.pad.vm.$emit('drag', { x: 140, y: 100 })
    vi.advanceTimersByTime(1000)
    expect(sent()).toEqual([])
    s.wrapper.destroy()
  })

  it('is not offered mid-print (KAN-2606): the button is off with the reason, and nothing streams', async () => {
    const s = show()
    s.store.state.printer.printer.print_stats.state = 'printing'
    await s.wrapper.vm.$nextTick()
    expect(s.vm.liveAvailable).toBe(false)
    expect(s.vm.liveReason).toBe('Not while printing')
    expect(s.vm.liveMoving).toBe(false)
    expect(s.wrapper.find('[data-tid="trackpad-live"]').attributes('disabled')).toBeDefined()
    s.pad.vm.$emit('drag-start', { x: 110, y: 100 })
    vi.advanceTimersByTime(1000)
    expect(sent()).toEqual([])
    s.wrapper.destroy()
  })
})

describe('Live drag: one MUON_JOG stream per drag', () => {
  it('streams MUON_JOG, never G1, and ends with FINAL=1 on release', () => {
    const s = show()
    s.pad.vm.$emit('drag-start', { x: 110, y: 100 })
    expect(jogLines()).toEqual(['MUON_JOG X=110 Y=100 SPEED=130'])
    s.pad.vm.$emit('drag', { x: 130, y: 100 })
    vi.advanceTimersByTime(120)
    expect(jogLines().at(-1)).toBe('MUON_JOG X=130 Y=100 SPEED=130')
    s.pad.vm.$emit('drag-end')
    expect(jogLines().at(-1)).toBe('MUON_JOG X=130 Y=100 SPEED=130 FINAL=1')
    // Released: nothing more is sent, not even a keepalive.
    const n = sent().length
    vi.advanceTimersByTime(2000)
    expect(sent()).toHaveLength(n)
    expect(sent().some(g => /\bG1\b/.test(g))).toBe(false)
    expect(s.vm.streaming).toBe(false)
    s.wrapper.destroy()
  })

  it('keeps the stream alive while the pointer is held still', () => {
    const s = show()
    s.pad.vm.$emit('drag-start', { x: 110, y: 100 })
    vi.advanceTimersByTime(650)
    expect(jogLines().length).toBeGreaterThanOrEqual(3)
    s.pad.vm.$emit('drag-cancel')
    s.wrapper.destroy()
  })

  it('is not stopped by the printer reading busy while the jog itself runs', async () => {
    const s = show()
    s.pad.vm.$emit('drag-start', { x: 110, y: 100 })
    s.store.getters['printer/getPrinterState'] = 'busy'
    await s.wrapper.vm.$nextTick()
    s.pad.vm.$emit('drag', { x: 120, y: 100 })
    vi.advanceTimersByTime(150)
    expect(jogLines().at(-1)).toBe('MUON_JOG X=120 Y=100 SPEED=130')
    expect(jogLines().includes('MUON_JOG STOP=1')).toBe(false)
    s.pad.vm.$emit('drag-cancel')
    s.wrapper.destroy()
  })

  it('stops on pointer cancel with one STOP=1', () => {
    const s = show()
    s.pad.vm.$emit('drag-start', { x: 110, y: 100 })
    s.pad.vm.$emit('drag-cancel')
    expect(jogLines().filter(l => l === 'MUON_JOG STOP=1')).toHaveLength(1)
    vi.advanceTimersByTime(1000)
    expect(jogLines().filter(l => l === 'MUON_JOG STOP=1')).toHaveLength(1)
    expect(s.vm.follower.following).toBe(false)
    s.wrapper.destroy()
  })

  it('stops when the window loses focus', () => {
    const s = show()
    s.pad.vm.$emit('drag-start', { x: 110, y: 100 })
    window.dispatchEvent(new Event('blur'))
    expect(jogLines().at(-1)).toBe('MUON_JOG STOP=1')
    expect(s.vm.streaming).toBe(false)
    s.wrapper.destroy()
  })

  it('stops when the tab is hidden', () => {
    const s = show()
    s.pad.vm.$emit('drag-start', { x: 110, y: 100 })
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(jogLines().at(-1)).toBe('MUON_JOG STOP=1')
    hidden.mockRestore()
    s.wrapper.destroy()
  })

  it('stops when the connection drops', async () => {
    const s = show()
    s.pad.vm.$emit('drag-start', { x: 110, y: 100 })
    s.store.getters['socket/getConnectionState'] = false
    await s.wrapper.vm.$nextTick()
    expect(s.vm.streaming).toBe(false)
    expect(s.vm.follower.following).toBe(false)
    s.wrapper.destroy()
  })

  it('stops, with STOP=1, when a print starts', async () => {
    const s = show()
    s.pad.vm.$emit('drag-start', { x: 110, y: 100 })
    s.store.state.printer.printer.print_stats.state = 'printing'
    await s.wrapper.vm.$nextTick()
    expect(s.vm.streaming).toBe(false)
    expect(jogLines().at(-1)).toBe('MUON_JOG STOP=1')
    s.wrapper.destroy()
  })

  it('stops and says why when the printer ends the jog (the notch, the contact guard)', async () => {
    const s = show()
    s.pad.vm.$emit('drag-start', { x: 110, y: 100 })
    s.store.state.printer.printer.muon_jog = { active: true, reason: '', sessions: 4, position: null }
    await s.wrapper.vm.$nextTick()
    s.store.state.printer.printer.muon_jog = { active: false, reason: 'refused: Nozzle is touching the plate', sessions: 4, position: null }
    await s.wrapper.vm.$nextTick()
    expect(s.vm.follower.following).toBe(false)
    expect(s.vm.dragRefusal).toMatch(/touching the plate/)
    s.wrapper.destroy()
  })

  it('does not start with the head unhomed, and sends nothing', () => {
    const s = show()
    s.store.state.printer.printer.toolhead.homed_axes = ''
    s.pad.vm.$emit('drag-start', { x: 110, y: 100 })
    expect(sent()).toEqual([])
    s.wrapper.destroy()
  })

  it('leaves the window and tab listeners when the tile goes', () => {
    const remove = vi.spyOn(window, 'removeEventListener')
    const s = show()
    s.wrapper.destroy()
    expect(remove).toHaveBeenCalledWith('blur', expect.any(Function))
  })
})

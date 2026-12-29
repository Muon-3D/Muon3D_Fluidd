import Vue from 'vue'
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { httpClientActions } from '@/api/httpClientActions'
import { fresh } from '@/services/print-start/__tests__/fresh'
import { notePrintInterrupted } from '@/services/print-start/interrupt'
import ControlMove from '../ControlMove.vue'
import ControlTrackpad from '../ControlTrackpad.vue'
import { panelStore, panelStubs, waits } from './panel-fixture'
import { handMoveLock, headStatus, scriptsInFlight } from '@/services/control/safe-move'
import { TRACKPAD_MODE_KEY } from '@/services/control/trackpad-mode'

const socket = vi.hoisted(() => ({ printerGcodeScript: vi.fn() }))
vi.mock('@/api/httpClientActions', () => ({ httpClientActions: { get: vi.fn() } }))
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
    // The pad itself is not drawn mid-print (KAN-2606), so there is no button to press.
    expect(s.wrapper.find('[data-tid="trackpad-live"]').exists()).toBe(false)
    s.pad.vm.$emit('drag-start', { x: 110, y: 100 })
    vi.advanceTimersByTime(1000)
    expect(sent()).toEqual([])
    s.wrapper.destroy()
  })
})

describe('Live drag: one MUON_JOG stream per drag', () => {
  it('streams MUON_JOG, never G1, and ends with STOP=1 on release (no FINAL, no run-on)', () => {
    const s = show()
    s.pad.vm.$emit('drag-start', { x: 110, y: 100 })
    expect(jogLines()).toEqual(['MUON_JOG X=110 Y=100 SPEED=130'])
    s.pad.vm.$emit('drag', { x: 130, y: 100 })
    vi.advanceTimersByTime(120)
    expect(jogLines().at(-1)).toBe('MUON_JOG X=130 Y=100 SPEED=130')
    s.pad.vm.$emit('drag-end')
    expect(jogLines().at(-1)).toBe('MUON_JOG STOP=1')
    expect(jogLines().some(l => l.includes('FINAL'))).toBe(false)
    // Released: nothing more is sent, not even a keepalive.
    const n = socket.printerGcodeScript.mock.calls.length
    vi.advanceTimersByTime(2000)
    expect(socket.printerGcodeScript.mock.calls).toHaveLength(n)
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

  it('does not start while the printer is busy with something else', () => {
    const s = show()
    s.store.getters['printer/getPrinterState'] = 'busy'
    s.pad.vm.$emit('drag-start', { x: 110, y: 100 })
    s.pad.vm.$emit('drag', { x: 120, y: 100 })
    vi.advanceTimersByTime(300)
    expect(sent()).toEqual([])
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

  it('keeps blur armed after release while the printer says the jog is active, and shows Stop', async () => {
    const s = show()
    s.pad.vm.$emit('drag-start', { x: 110, y: 100 })
    s.pad.vm.$emit('drag-end')
    s.store.state.printer.printer.muon_jog = { active: true, reason: '', sessions: 4, position: null }
    await s.wrapper.vm.$nextTick()
    expect(s.vm.jogRunning).toBe(true)
    expect(s.wrapper.find('[data-tid="trackpad-stop"]').exists()).toBe(true)
    socket.printerGcodeScript.mockClear()
    window.dispatchEvent(new Event('blur'))
    expect(sent()).toContain('MUON_JOG STOP=1')
    s.store.state.printer.printer.muon_jog = { active: false, reason: 'stopped', sessions: 4, position: null }
    await s.wrapper.vm.$nextTick()
    expect(s.vm.jogRunning).toBe(false)
    expect(s.wrapper.find('[data-tid="trackpad-stop"]').exists()).toBe(false)
    s.wrapper.destroy()
  })

  it('the Stop control sends STOP=1', async () => {
    const s = show()
    s.pad.vm.$emit('drag-start', { x: 110, y: 100 })
    s.pad.vm.$emit('drag-end')
    s.store.state.printer.printer.muon_jog = { active: true, reason: '', sessions: 4, position: null }
    await s.wrapper.vm.$nextTick()
    socket.printerGcodeScript.mockClear()
    await s.wrapper.find('[data-tid="trackpad-stop"]').trigger('click')
    expect(sent()).toEqual(['MUON_JOG STOP=1'])
    s.wrapper.destroy()
  })

  it('sends nothing more once the printer ended the jog mid-drag, until the next pointer-down', async () => {
    const s = show()
    s.pad.vm.$emit('drag-start', { x: 110, y: 100 })
    s.store.state.printer.printer.muon_jog = { active: true, reason: '', sessions: 4, position: null }
    await s.wrapper.vm.$nextTick()
    s.store.state.printer.printer.muon_jog = { active: false, reason: 'homing started', sessions: 4, position: null }
    await s.wrapper.vm.$nextTick()
    socket.printerGcodeScript.mockClear()
    s.pad.vm.$emit('drag', { x: 130, y: 100 })
    vi.advanceTimersByTime(1000)
    s.pad.vm.$emit('drag-end')
    expect(sent()).toEqual([])
    s.wrapper.destroy()
  })

  it('refuses to start while another device is moving the printer', () => {
    const s = show()
    s.store.state.printer.printer.muon_jog = { active: true, reason: '', sessions: 8, position: null }
    s.pad.vm.$emit('drag-start', { x: 110, y: 100 })
    expect(sent()).toEqual([])
    expect(s.vm.dragRefusal).toBe('Another device is moving the printer.')
    s.wrapper.destroy()
  })

  it('does not echo each jog line to the console', () => {
    const s = show()
    const echo = vi.spyOn(s.vm, 'addConsoleEntry')
    s.pad.vm.$emit('drag-start', { x: 110, y: 100 })
    s.pad.vm.$emit('drag', { x: 130, y: 100 })
    vi.advanceTimersByTime(300)
    expect(echo).not.toHaveBeenCalled()
    s.wrapper.destroy()
  })

  it('leaves the window and tab listeners when the tile goes', () => {
    const remove = vi.spyOn(window, 'removeEventListener')
    const s = show()
    s.wrapper.destroy()
    expect(remove).toHaveBeenCalledWith('blur', expect.any(Function))
  })
})

it('does not start a live stream without the toolhead', () => {
  const s = show()
  Vue.set(s.store.state.printer.printer, 'm1_machine', { missing: { home_xy: ['toolhead_disconnected'] } })
  s.pad.vm.$emit('drag-start', { x: 110, y: 100 })
  s.pad.vm.$emit('drag', { x: 120, y: 100 })
  expect(jogLines()).toEqual([])
  s.wrapper.destroy()
})

it.each(['release', 'cancel', 'failed', 'missing', 'late', 'stop', 'success'])('M7 checks a live jog before its first target and honours %s during the read', async reason => {
  const s = show()
  const machine = { missing: { home_xy: [] } }
  Vue.set(s.store.state.printer.printer, 'm1_machine', machine)
  const answer = fresh()
  Object.assign(answer.data.result.status, { m1_machine: reason === 'missing' ? { missing: { home_xy: ['column_absent'] } } : machine })
  let finish!: () => void
  const response = new Promise((resolve, reject) => { finish = () => reason === 'failed' ? reject(new Error('offline')) : resolve(answer) })
  const read = vi.spyOn(httpClientActions, 'get').mockReturnValue(response as never)
  s.pad.vm.$emit('drag-start', { x: 110, y: 100 })
  expect(jogLines()).toEqual([])
  expect(read).toHaveBeenCalledOnce()
  if (reason === 'release') s.pad.vm.$emit('drag-end')
  if (reason === 'cancel') s.vm.dragCancel()
  if (reason === 'late') vi.setSystemTime(3001)
  if (reason === 'stop') notePrintInterrupted()
  finish()
  await vi.advanceTimersByTimeAsync(0)
  if (reason === 'success') {
    expect(jogLines()).toHaveLength(1)
    s.pad.vm.$emit('drag-end')
    expect(jogLines().at(-1)).toBe('MUON_JOG STOP=1')
    expect(read).toHaveBeenCalledOnce()
  } else expect(jogLines()).toEqual([])
  s.wrapper.destroy()
})

it.each(['blur', 'pagehide', 'lost part', 'disconnect', 'switch mode', 'destroy'])('keeps a pending live drag cancelled after %s', async reason => {
  const s = show()
  const machine = { missing: { home_xy: [] as string[] } }
  Vue.set(s.store.state.printer.printer, 'm1_machine', machine)
  const answer = fresh()
  Object.assign(answer.data.result.status, { m1_machine: machine })
  let finish!: () => void
  const response = new Promise(resolve => { finish = () => resolve(answer) })
  vi.spyOn(httpClientActions, 'get').mockReturnValue(response as never)
  s.pad.vm.$emit('drag-start', { x: 110, y: 100 })
  if (reason === 'blur' || reason === 'pagehide') window.dispatchEvent(new Event(reason))
  if (reason === 'lost part') { machine.missing.home_xy = ['toolhead_disconnected']; machine.missing.home_xy = [] }
  if (reason === 'disconnect') { s.store.getters['socket/getConnectionState'] = false; s.store.getters['socket/getConnectionState'] = true }
  if (reason === 'switch mode') s.vm.setMode('release')
  if (reason === 'destroy') s.wrapper.destroy()
  finish()
  await vi.advanceTimersByTimeAsync(200)
  expect(jogLines()).toEqual([])
  if (reason !== 'destroy') s.wrapper.destroy()
})

it.each(['ok', 'fault', 'slow', 'release', 'field disappears'])('renews the report on a continuous jog and never holds its STOP on %s', async next => {
  const s = show()
  const machine = { missing: { home_xy: [] } }
  Vue.set(s.store.state.printer.printer, 'm1_machine', machine)
  const answer = fresh()
  Object.assign(answer.data.result.status, { m1_machine: machine })
  const read = vi.spyOn(httpClientActions, 'get').mockResolvedValueOnce(answer as never)
  const nextAnswer = fresh()
  Object.assign(nextAnswer.data.result.status, { m1_machine: next === 'fault' ? { missing: { home_xy: ['column_absent'] } } : machine })
  let finish!: () => void
  const response = new Promise(resolve => { finish = () => resolve(nextAnswer) })
  read.mockReturnValue(response as never)
  s.pad.vm.$emit('drag-start', { x: 110, y: 100 })
  await vi.advanceTimersByTimeAsync(10)
  expect(jogLines()).toEqual(['MUON_JOG X=110 Y=100 SPEED=130'])
  s.pad.vm.$emit('drag', { x: 121, y: 100 })
  await vi.advanceTimersByTimeAsync(2100)
  expect(read).toHaveBeenCalledTimes(2)
  if (next === 'field disappears') Vue.delete(machine.missing, 'home_xy')
  if (next === 'slow') await vi.advanceTimersByTimeAsync(1100)
  if (next === 'release') {
    s.pad.vm.$emit('drag-end')
    expect(jogLines().at(-1)).toBe('MUON_JOG STOP=1')
  }
  finish()
  await vi.advanceTimersByTimeAsync(1100)
  if (next === 'ok') {
    expect(jogLines().at(-1)).toBe('MUON_JOG X=121 Y=100 SPEED=130')
    s.pad.vm.$emit('drag-end')
  }
  expect(jogLines().at(-1)).toBe('MUON_JOG STOP=1')
  expect(jogLines().filter(l => l === 'MUON_JOG STOP=1')).toHaveLength(1)
  const count = sent().length
  await vi.advanceTimersByTimeAsync(3500)
  expect(sent()).toHaveLength(count)
  s.wrapper.destroy()
})

it.each(['age', 'interrupt', 'cancel'])('drops a release queued behind a script on %s', async reason => {
  const s = show({ mode: 'release' })
  scriptsInFlight.count = 1
  s.pad.vm.$emit('pick', { x: 110, y: 100 })
  s.pad.vm.$emit('release')
  expect(s.vm.queued).toBe(true)
  if (reason === 'interrupt') notePrintInterrupted()
  if (reason === 'age') await vi.advanceTimersByTimeAsync(3050)
  if (reason === 'cancel') s.vm.dragCancel()
  scriptsInFlight.count = 0
  await vi.advanceTimersByTimeAsync(300)
  expect(sent()).toEqual([])
  if (reason === 'age') expect(s.vm.dragRefusal).toMatch(/too long/i)
  s.wrapper.destroy()
})

it.each(['release', 'live'])('counts the initial pointer time in %s mode', mode => {
  const s = show({ mode })
  const pad = s.pad.vm as any
  const event = { pointerId: 3, pointerType: 'mouse', button: 0, clientX: 100, clientY: 80 }
  pad.onDown(event)
  s.pad.vm.$emit('pick', { x: 110, y: 100 })
  vi.advanceTimersByTime(3001)
  if (mode === 'release') pad.onUp(event)
  else s.pad.vm.$emit('drag-start', { x: 110, y: 100 })
  expect(sent()).toEqual([])
  s.wrapper.destroy()
})

it('M3 allows an uninterrupted live jog to keep going without a parts report', async () => {
  const s = show()
  Vue.set(s.store.state.printer.printer, 'm1_machine', { missing: { print: [] } })
  const read = vi.spyOn(httpClientActions, 'get')
  s.pad.vm.$emit('drag-start', { x: 110, y: 100 })
  await vi.advanceTimersByTimeAsync(4100)
  s.pad.vm.$emit('drag', { x: 120, y: 100 })
  await vi.advanceTimersByTimeAsync(150)
  expect(jogLines().at(-1)).toBe('MUON_JOG X=120 Y=100 SPEED=130')
  expect(read).not.toHaveBeenCalled()
  s.pad.vm.$emit('drag-end')
  expect(jogLines().at(-1)).toBe('MUON_JOG STOP=1')
  s.wrapper.destroy()
})

it.each([true, false])('M7 renews through outstanding targets of this jog only, own=%s', async own => {
  const { trackScript } = await import('@/services/control/safe-move')
  const s = show()
  const machine = { missing: { home_xy: [] } }
  Vue.set(s.store.state.printer.printer, 'm1_machine', machine)
  const answer = fresh()
  Object.assign(answer.data.result.status, { m1_machine: machine })
  vi.spyOn(httpClientActions, 'get').mockResolvedValue(answer as never)
  let finish!: () => void
  const waiting = new Promise<void>(resolve => { finish = resolve })
  socket.printerGcodeScript.mockImplementationOnce(() => own ? trackScript(waiting) : undefined)
  s.pad.vm.$emit('drag-start', { x: 110, y: 100 })
  await vi.advanceTimersByTimeAsync(50)
  if (!own) trackScript(waiting)
  expect(scriptsInFlight.count).toBe(1)
  await vi.advanceTimersByTimeAsync(2100)
  expect(jogLines().includes('MUON_JOG STOP=1')).toBe(!own)
  s.pad.vm.$emit('drag-end')
  expect(jogLines().filter(line => line === 'MUON_JOG STOP=1')).toHaveLength(1)
  finish()
  await vi.advanceTimersByTimeAsync(0)
  expect(scriptsInFlight.count).toBe(0)
  s.wrapper.destroy()
})

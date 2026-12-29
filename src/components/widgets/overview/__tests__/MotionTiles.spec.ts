import Vue from 'vue'
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import PositionTile from '../tiles/PositionTile.vue'
import ZOffsetTile from '../tiles/ZOffsetTile.vue'
import JogTile from '../tiles/JogTile.vue'
import { resetSocket, sent, tileMount, tileStore } from './fixture'
import { handMoveLock, headStatus, noteOwnMotion, ownMotion, releaseHandMove } from '@/services/control/safe-move'
import { X_RIGHT } from '@/services/machine/orientation'

vi.mock('@/api/socketActions', async () => ({ SocketActions: (await import('./fixture')).socket }))

const m = (C: any, store: ReturnType<typeof tileStore>) => mount(C, tileMount(store))
const seg = (w: any, group: string, label: string) => w.findAll(`[aria-label="${group}"] button`).wrappers.find((b: any) => b.text() === label)
afterEach(() => { resetSocket(); handMoveLock.target = null; ownMotion.until = 0 })

describe('PositionTile', () => {
  it('renders with no data as not homed, with no per-axis home buttons', () => {
    const w = m(PositionTile, tileStore({ empty: true }))
    expect(w.text()).toContain('Position')
    expect(w.findAll('[data-tid="axis-not-homed"]')).toHaveLength(3)
    for (const axis of ['x', 'y', 'z']) expect(w.find(`[data-tid="home-${axis}"]`).exists()).toBe(false)
    expect(w.findAll('.ot__head button').wrappers.map(b => b.attributes('aria-label'))).toEqual(['Home XY', 'Home all', 'Motors off'])
    expect(w.find('[data-tid="tile-state"]').exists()).toBe(false)
    w.destroy()
  })

  it('shows the live X, Y and Z and that it is homed', () => {
    const w = m(PositionTile, tileStore())
    expect(w.findAll('[data-tid="axis"]').wrappers.map(a => a.find('b').text())).toEqual(['100.0', '87.0', '12.40'])
    expect(w.find('[data-tid="tile-state"]').exists()).toBe(false)
    w.destroy()
  })

  it('has Home XY, Home, Motors off as title-bar icons, sends G28 X Y / G28 / M84, and hides while printing', async () => {
    headStatus.fresh = true
    const store = tileStore()
    store.state.printer.printer.toolhead.homed_axes = 'xy'
    const w = m(PositionTile, store)
    for (const axis of ['x', 'y', 'z']) expect(w.find(`[data-tid="home-${axis}"]`).exists()).toBe(false)
    const buttons = w.findAll('.ot__head button')
    expect(buttons.wrappers.map(b => b.attributes('aria-label'))).toEqual(['Home XY', 'Home all', 'Motors off'])
    await w.find('[data-tid="home-xy"]').trigger('click')
    await w.find('[data-tid="home-all"]').trigger('click')
    await w.find('[data-tid="motors-off"]').trigger('click')
    expect(sent()).toEqual(['G28 X Y', 'G28', 'M84'])
    w.destroy()
    resetSocket()
    const busyStore = tileStore({ printing: true })
    busyStore.state.printer.printer.toolhead.homed_axes = 'xy'
    const busy = m(PositionTile, busyStore)
    // KAN-2606: mid-print the Home and Motors off controls are not there at all, only a plain line.
    expect(busy.find('[data-tid="position-title-actions"]').exists()).toBe(false)
    expect(busy.find('[data-tid="home-xy"]').exists()).toBe(false)
    expect(busy.find('[data-tid="home-all"]').exists()).toBe(false)
    expect(busy.find('[data-tid="motors-off"]').exists()).toBe(false)
    expect(busy.find('[data-tid="position-printing"]').text()).toBe('Moving the toolhead is off while printing.')
    busy.destroy()
  })

  it('disables the top row when Klipper is not ready, and has no endstops menu', async () => {
    const off = tileStore()
    Vue.set(off.getters, 'printer/getKlippyReady', false)
    const w = m(PositionTile, off)
    expect(w.find('[data-tid="tile-more"]').exists()).toBe(false)
    expect(w.text()).not.toContain('Endstops')
    const buttons = w.findAll('.ot__head button')
    expect(buttons).toHaveLength(3)
    for (const b of buttons.wrappers) {
      expect(b.attributes('disabled')).toBeDefined()
      await b.trigger('click')
    }
    expect(sent()).toEqual([])
    w.destroy()
  })

  it('disables Home XY with the plain reason when Klipper says home_xy is not ready, leaving Home and Motors off enabled', async () => {
    const store = tileStore()
    store.state.printer.printer.m1_machine = {
      ready: { home_xy: false },
      missing: { home_xy: ['toolhead_disconnected'] }
    }
    const w = m(PositionTile, store)
    const homeXY = w.find('[data-tid="home-xy"]')
    expect(homeXY.exists()).toBe(true)
    expect(homeXY.attributes('disabled')).toBeDefined()
    expect(homeXY.attributes('title')).toBe('Connect the toolhead first')
    expect(w.find('[data-tid="home-xy-reason"]').text()).toBe('Connect the toolhead first')
    expect(w.find('[data-tid="home-all"]').attributes('disabled')).toBeUndefined()
    expect(w.find('[data-tid="motors-off"]').attributes('disabled')).toBeUndefined()
    await homeXY.trigger('click')
    expect(sent()).toEqual([])
    w.destroy()
  })
})

describe('ZOffsetTile', () => {
  it('renders with no data as 0.000', () => {
    const w = m(ZOffsetTile, tileStore({ empty: true }))
    expect(w.find('[data-tid="zoffset-value"]').text()).toContain('0.000')
    w.destroy()
  })

  it('shows the live offset with a real minus sign', () => {
    const w = m(ZOffsetTile, tileStore())
    expect(w.find('[data-tid="zoffset-value"]').text()).toContain('−0.045')
    w.destroy()
  })

  it('babysteps the nozzle in steps of 0.005 by default, closer and further', async () => {
    headStatus.fresh = true // a nudge closer waits for the head position (KAN-1745)
    const w = m(ZOffsetTile, tileStore())
    await w.find('[data-tid="zoffset-down"]').trigger('click')
    await w.find('[data-tid="zoffset-up"]').trigger('click')
    expect(sent()).toEqual(['SET_GCODE_OFFSET Z_ADJUST=-0.005 MOVE=1', 'SET_GCODE_OFFSET Z_ADJUST=+0.005 MOVE=1'])
    w.destroy()
  })

  it('takes a bigger step from the popover', async () => {
    const w = m(ZOffsetTile, tileStore())
    await w.find('[data-tid="tile-door"]').trigger('click')
    await seg(w, 'Step size', '0.05').trigger('click')
    await w.find('[data-tid="zoffset-up"]').trigger('click')
    expect(sent()).toEqual(['SET_GCODE_OFFSET Z_ADJUST=+0.05 MOVE=1'])
    w.destroy()
  })

  it('refuses when Z is not homed, or the printer is not ready', async () => {
    const store = tileStore()
    store.state.printer.printer.toolhead.homed_axes = 'xy'
    const w = m(ZOffsetTile, store)
    expect(w.find('[data-tid="zoffset-up"]').attributes('disabled')).toBeDefined()
    await w.find('[data-tid="zoffset-up"]').trigger('click')
    expect(sent()).toEqual([])
    w.destroy()
    const off = tileStore()
    Vue.set(off.getters, 'printer/getKlippyReady', false)
    const w2 = m(ZOffsetTile, off)
    expect(w2.find('[data-tid="zoffset-down"]').attributes('disabled')).toBeDefined()
    w2.destroy()
  })

  it('refuses a nudge closer with the head idle low over the notch, as Control\'s card does; raising still goes', async () => {
    headStatus.fresh = true
    const notch = { no_go_region_1_min: [75, 0], no_go_region_1_max: [125, 34], no_go_boundary_tolerance: 10, no_go_traverse_z: 6 }
    const over = tileStore()
    const p = over.state.printer.printer
    p.toolhead.position = [100, 10, 2, 0]
    p.gcode_move.gcode_position = [100, 10, 2, 0]
    p.configfile.settings = { ...p.configfile.settings, bed_mesh: notch }
    const w = m(ZOffsetTile, over)
    expect(w.find('[data-tid="zoffset-down"]').attributes('disabled')).toBeDefined()
    expect(w.find('[data-tid="zoffset-down"]').attributes('title')).toMatch(/over the bed notch/)
    ;(w.vm as any).nudge(-0.005)
    await w.find('[data-tid="zoffset-up"]').trigger('click')
    expect(sent()).toEqual(['SET_GCODE_OFFSET Z_ADJUST=+0.005 MOVE=1'])
    w.destroy()
    const away = tileStore()
    const a = away.state.printer.printer
    a.toolhead.position = [160, 100, 2, 0]
    a.gcode_move.gcode_position = [160, 100, 2, 0]
    a.configfile.settings = { ...a.configfile.settings, bed_mesh: notch }
    const w2 = m(ZOffsetTile, away)
    await w2.find('[data-tid="zoffset-down"]').trigger('click')
    expect(sent()).toEqual(['SET_GCODE_OFFSET Z_ADJUST=+0.005 MOVE=1', 'SET_GCODE_OFFSET Z_ADJUST=-0.005 MOVE=1'])
    w2.destroy()
  })

  it('saves to config and runs probe calibration from the three dots only when the printer can', async () => {
    const store = tileStore()
    Vue.set(store.getters, 'printer/getAvailableCommands', { Z_OFFSET_APPLY_PROBE: {}, PROBE_CALIBRATE: {} })
    const w = m(ZOffsetTile, store)
    await w.find('[data-tid="tile-more"]').trigger('click')
    expect(w.findAll('[data-menu]').wrappers.map(i => i.attributes('data-menu'))).toEqual(['save', 'calibrate'])
    await w.find('[data-menu="save"]').trigger('click')
    expect(sent()).toEqual(['Z_OFFSET_APPLY_PROBE'])
    w.destroy()
  })
})

describe('JogTile', () => {
  it('renders with no data, every button locked', () => {
    const w = m(JogTile, tileStore({ empty: true }))
    expect(w.text()).toContain('Jog')
    expect(w.findAll('button[data-jog]:not([data-jog="home"])').wrappers.every(b => b.attributes('disabled') !== undefined)).toBe(true)
    w.destroy()
  })

  it('moves by the chosen step, along the plate directions, right as M1_VIEW draws it', async () => {
    headStatus.fresh = true
    const w = m(JogTile, tileStore())
    // Each hand move waits for the last to land (KAN-1745); the test lands it.
    await w.find('[data-jog="x+"]').trigger('click')
    releaseHandMove()
    await seg(w, 'Step', '10 mm').trigger('click')
    await w.find('[data-jog="x-"]').trigger('click')
    releaseHandMove()
    await w.find('[data-jog="z+"]').trigger('click')
    const lines = sent()
    expect(lines).toHaveLength(3)
    // Right on the pad is X_RIGHT: the same way the Control trackpad and jog keys go.
    expect(lines[0]).toContain(`G1 X${X_RIGHT} F7800`)
    expect(lines[1]).toContain(`G1 X${-10 * X_RIGHT} F7800`)
    expect(lines[2]).toContain('G1 Z10 F600')
    w.destroy()
  })

  it('has no Home all: the middle is an inert spot (Home all is on the Trackpad)', async () => {
    const w = m(JogTile, tileStore())
    expect(w.find('button[data-jog="home"]').exists()).toBe(false)
    await w.find('[data-jog="centre"]').trigger('click')
    expect(sent()).toEqual([])
    w.destroy()
  })

  it('refuses to move while printing, when unhomed, or when not ready', async () => {
    const busy = m(JogTile, tileStore({ printing: true }))
    // KAN-2606: mid-print the keys are not there at all, only a plain line.
    expect(busy.find('[data-jog="x+"]').exists()).toBe(false)
    expect(busy.find('[data-tid="jog-printing"]').text()).toBe('Moving the toolhead is off while printing.')
    busy.destroy()
    const unhomed = tileStore()
    unhomed.state.printer.printer.toolhead.homed_axes = ''
    const u = m(JogTile, unhomed)
    expect(u.find('[data-jog="x+"]').attributes('disabled')).toBeDefined()
    u.destroy()
    expect(sent()).toEqual([])
  })

  it('has no three-dots menu: the three Position icons are in the title bar, and bed screws is a link', async () => {
    const store = tileStore()
    Vue.set(store.getters, 'printer/getAvailableCommands', { BED_SCREWS_ADJUST: {} })
    const w = m(JogTile, store)
    expect(w.find('[data-tid="tile-more"]').exists()).toBe(false)
    expect(w.findAll('.ot__head button').wrappers.map(b => b.attributes('aria-label'))).toEqual(['Home XY', 'Home all', 'Motors off'])
    await w.find('[data-tid="motors-off"]').trigger('click')
    expect(sent()).toEqual(['M84'])
    expect(w.find('[data-tid="jog-screws"]').exists()).toBe(true)
    w.destroy()
  })

  it('bed screws asks the plate check first, and sends only after the yes', async () => {
    const store = tileStore()
    Vue.set(store.getters, 'printer/getAvailableCommands', { BED_SCREWS_ADJUST: {} })
    Vue.set(store.state, 'history', { jobs: [{ start_time: 1, status: 'completed', filament_used: 500 }] })
    for (const [answer, lines] of [[false, []], [true, ['BED_SCREWS_ADJUST']]] as const) {
      const confirm = vi.fn().mockResolvedValue(answer)
      const mounted = tileMount(store)
      const w = mount(JogTile, { ...mounted, mocks: { ...mounted.mocks, $confirm: confirm } } as any)
      await w.find('[data-tid="jog-screws"]').trigger('click')
      await new Promise(resolve => setTimeout(resolve, 0))
      expect(confirm.mock.calls[0][1]).toMatchObject({ plateCheck: true })
      expect(sent()).toEqual(lines)
      w.destroy()
    }
  })
})

/* KAN-2120: only a real print says "printing"; the page's own move in flight doesn't lock anything. */
describe('JogTile while the printer is busy', () => {
  const busyStore = () => {
    const store = tileStore()
    // idle_timeout reads Printing (a move is running), print_stats does not: Fluidd calls that "busy".
    Vue.set(store.getters, 'printer/getPrinterState', 'busy')
    return store
  }
  const panelKey = (w: any) => (w.vm as unknown as { panelTarget: string }).panelTarget

  it('busy with something else (homing, a macro): disabled, and the pill says Busy, not printing', () => {
    const w = m(JogTile, busyStore())
    expect(w.find('[data-jog="x+"]').attributes('disabled')).toBeDefined()
    expect(w.find('[data-tid="tile-state"]').text()).toBe('Busy')
    expect(w.text()).not.toMatch(/printing/i)
    w.destroy()
  })

  it('busy with this page\'s own hand move: the keys stay live and nothing says printing', async () => {
    const store = busyStore()
    const w = m(JogTile, store)
    noteOwnMotion(panelKey(w), Date.now(), 0)
    // The window is not reactive by itself: a fresh mount reads it.
    w.destroy()
    const again = m(JogTile, store)
    expect(again.find('[data-jog="x+"]').attributes('disabled')).toBeUndefined()
    expect(again.text()).not.toMatch(/printing/i)
    again.destroy()
  })

  it('a real print still locks it, even inside the own-move window', () => {
    const store = tileStore({ printing: true })
    const w = m(JogTile, store)
    noteOwnMotion(panelKey(w), Date.now(), 0)
    w.destroy()
    const again = m(JogTile, store)
    expect(again.find('[data-jog="x+"]').exists()).toBe(false)
    expect(again.find('[data-tid="jog-printing"]').exists()).toBe(true)
    expect(again.find('[data-tid="tile-state"]').text()).toBe('Printing')
    again.destroy()
  })

  it('the own-move window is for this printer only, and ends', () => {
    noteOwnMotion('another-printer', Date.now(), 0)
    const w = m(JogTile, busyStore())
    expect(w.find('[data-jog="x+"]').attributes('disabled')).toBeDefined()
    w.destroy()
    noteOwnMotion('x', Date.now() - 60_000, 0)
    expect(ownMotion.until).toBeLessThan(Date.now())
    releaseHandMove()
    expect(ownMotion.until).toBe(0)
  })
})

it.each(['home-xy', 'home-all', 'zoffset-down', 'zoffset-up'])('counts the %s press before release and sends nothing stale', async id => {
  vi.useFakeTimers()
  headStatus.fresh = true
  const w = m(id.startsWith('home') ? PositionTile : ZOffsetTile, tileStore())
  try {
    const button = w.find('[data-tid="' + id + '"]')
    expect(button.attributes('disabled')).toBeUndefined()
    await button.trigger('pointerdown')
    vi.advanceTimersByTime(3001)
    await button.trigger('click')
    expect(sent()).toEqual([])
    await button.trigger('pointerdown')
    await button.trigger('click')
    expect(sent()).toHaveLength(1)
  } finally {
    w.destroy()
    vi.useRealTimers()
  }
})

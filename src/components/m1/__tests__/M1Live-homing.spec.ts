import Vue from 'vue'
import { shallowMount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { liveSyncFor } from '@/services/m1-3d/live-sync'

vi.mock('@/services/m1-3d/parked', () => ({ canDrawWebgl: () => false, prebuild: vi.fn(), park: vi.fn(), takeParked: () => null, viewerKey: () => '' }))
vi.mock('@/services/startup/idle', () => ({ afterFirstPaint: vi.fn() }))
vi.mock('@/services/muon-cloud/state', () => ({ cloudState: { activePrinterId: null } }))

const { default: M1Live } = await import('../M1Live.vue')

type After = (action: { type: string, payload: { key: string } }) => void

/** The page beside a printer that homes by itself, asked for at its own knob: nobody here pressed anything. */
function page () {
  let after: After = () => {}
  const state = Vue.observable({
    printer: {
      printer: {
        toolhead: { position: [60, 40, 50, 0], homed_axes: 'xyz' },
        motion_report: { live_position: [60, 40, 50, 0], live_velocity: 0, live_extruder_velocity: 0 },
        homing_scope: { in_scope: false },
        webhooks: { state: 'ready' },
        print_stats: {},
        idle_timeout: {},
        configfile: { settings: { stepper_x: { position_endstop: 200, homing_positive_dir: true, homing_speed: 60 }, stepper_y: { position_endstop: 180, homing_positive_dir: true, homing_speed: 60 }, stepper_z: { position_endstop: 0, homing_positive_dir: false, homing_speed: 5 } } },
        save_variables: {}
      }
    },
    gcodePreview: { parserWorker: null },
    console: { console: [] },
    config: { apiUrl: 'http://homing.test', uiSettings: { general: {} } },
    socket: { open: true, ready: true, acceptingNotifications: true },
    version: {}
  })
  const mocks = {
    $t: (key: string) => key,
    $store: {
      state,
      getters: new Proxy({ 'printer/getPrintProgress': 0, 'printer/getPins': [], 'printer/getAllLeds': [], 'gcodePreview/getFile': undefined } as Record<string, unknown>, { get: (t, key) => t[key as string] ?? (() => undefined) }),
      subscribeAction: (s: { after: After }) => {
        after = s.after
        return () => {}
      }
    },
    $vuetify: { theme: { dark: true }, breakpoint: {} },
    $waits: {}
  }
  const wrapper = shallowMount(M1Live, { mocks, computed: { dark: () => true } })
  const report = async (y: number, velocity: number, ms: number) => {
    vi.advanceTimersByTime(ms)
    state.printer.printer.motion_report = { live_position: [60, y, 50, 0], live_velocity: velocity, live_extruder_velocity: 0 }
    after({ type: 'printer/onFastNotifyStatusUpdate', payload: { key: 'motion_report' } })
    await Vue.nextTick()
  }
  return { wrapper, state, report }
}

describe('a homing the printer began by itself', () => {
  afterEach(() => { vi.useRealTimers() })

  it('is drawn towards the ends the printer’s settings name, and said by the axis that is seen to move', async () => {
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] })
    const { wrapper, state, report } = page()
    const sync = liveSyncFor('http://homing.test')
    expect(wrapper.vm.machine.homing).toBe('none')
    sync.setPose({ x: 60, y: 40, z: 50, led: false, progress: 0 })
    sync.frame(performance.now())

    state.printer.printer.homing_scope = { in_scope: true }
    await Vue.nextTick()
    expect(wrapper.vm.machine.homing).toBe('unknown')
    // The number that begins the search is not a place, and not an axis moving.
    await report(-90, 0, 250)
    expect(wrapper.vm.machine.homing).toBe('unknown')
    await report(-75, 60, 250)
    await report(-60, 60, 250)
    expect(wrapper.vm.machine.homing).toBe('y')
    expect(wrapper.vm.said).toBe('Homing the Y axis.')
    vi.advanceTimersByTime(3000)
    expect(sync.frame(performance.now())).toMatchObject({ drawn: { x: 60, y: 180, z: 50 }, guided: true })

    state.printer.printer.homing_scope = { in_scope: false }
    await Vue.nextTick()
    expect(wrapper.vm.machine.homing).toBe('none')
    wrapper.destroy()
  })
})

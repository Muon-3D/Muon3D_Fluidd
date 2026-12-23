import Vue from 'vue'
import { shallowMount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Jobs from '../Jobs.vue'
import { EventBus } from '@/eventBus'
import { clearPending, partsGate } from '@/services/setup-anim/gate'

// KAN-13162: the next print from the queue is a print like any other.
const start = vi.hoisted(() => vi.fn())
vi.mock('@/api/socketActions', () => ({ SocketActions: { serverJobQueueStart: start, serverFilesGetDirectory: vi.fn() } }))

const said: string[] = []
const hear = (m: { text?: string }) => { said.push(m.text ?? '') }
EventBus.bus.$on('flashMessage', hear)

function show ({ state = 'standby', missing = [] as string[], automatic = false, queueState = 'paused', confirm = vi.fn(async () => true) } = {}) {
  const queued = Vue.observable({ jobs: [{ job_id: 'q1', filename: 'gear.gcode' }, { job_id: 'q2', filename: 'clip.gcode' }] })
  const w = shallowMount(Jobs, {
    mocks: {
      $store: {
        state: { files: { pathFiles: {} }, jobQueue: { queue_state: queueState }, config: { apiUrl: '', uiSettings: { general: {} } }, socket: {}, history: { jobs: [] }, printer: { printer: { print_stats: { state }, m1_machine: { missing: { print: missing }, gate: null } } } },
        getters: {
          'files/getDirectory': () => [],
          'files/getCurrentPathByRoot': () => '',
          'files/getUsage': { free: 1e9 },
          'files/getRootProperties': () => ({}),
          'files/getFile': () => ({ filename: 'gear.gcode', filament_type: 'PLA', estimated_time: 600 }),
          'server/componentSupport': () => true,
          'server/getConfig': { job_queue: { automatic_transition: automatic } },
          'printer/getPrinterState': state === 'standby' ? 'ready' : state
        },
        dispatch: vi.fn()
      },
      $confirm: confirm,
      $route: { path: '/p/jobs', params: {} },
      $router: { push: vi.fn(async () => undefined) },
      $vuetify: { breakpoint: { mobile: false } }
    },
    computed: { queue: () => queued.jobs, jobFile: () => '', printerName: () => 'Boxwood', isMobileViewport: () => false, commandTarget: () => 'a|p', commandControlAvailable: () => true, controlReady: () => true, material: () => ({ name: 'PLA' }) },
    stubs: ['frame-icon', 'job-menu', 'job-picture', 'tone-pill', 'file-name-dialog', 'v-dialog']
  } as any)
  return { w, vm: w.vm as any, confirm, queued, tid: (id: string) => w.find(`[data-tid="${id}"]`) }
}

afterEach(() => { start.mockReset(); said.length = 0; clearPending() })

describe('Start in the queue', () => {
  it('asks the questions of every print, about the next file, and starts on the yes', async () => {
    const { vm, confirm, w } = show()
    await vm.startQueue()
    expect((confirm.mock.calls as unknown[][])[0][1]).toMatchObject({ buttonTrueText: 'Start print', preprint: { file: expect.stringMatching(/gear/i) } })
    expect(start).toHaveBeenCalledOnce()
    w.destroy()
  })

  it('a no starts nothing', async () => {
    const { vm, w } = show({ confirm: vi.fn(async () => false) })
    await vm.startQueue()
    expect(start).not.toHaveBeenCalled()
    w.destroy()
  })

  it('a missing part is asked for after the yes, and nothing starts', async () => {
    const { vm, w } = show({ missing: ['plate_absent'] })
    await vm.startQueue()
    expect(partsGate.pending?.action).toBe('print')
    expect(start).not.toHaveBeenCalled()
    w.destroy()
  })

  it('another job is next by the time of the yes: nothing starts, and it is said', async () => {
    const shown = show({ confirm: vi.fn(async () => { shown.queued.jobs = [{ job_id: 'q2', filename: 'clip.gcode' }]; return true }) })
    await shown.vm.startQueue()
    expect(start).not.toHaveBeenCalled()
    expect(said).toEqual(['The queue has changed. Press Start again.'])
    shown.w.destroy()
  })
})

describe('what the queue says', () => {
  it('it waits for Start; while a print runs Start is off', () => {
    const idle = show()
    expect(idle.tid('jobs-queue-hint').text()).toBe('Waits for Start')
    expect(idle.tid('jobs-queue-start').attributes('disabled')).toBeUndefined()
    expect(idle.tid('jobs-queue-automatic').exists()).toBe(false)
    idle.w.destroy()
    const printing = show({ state: 'printing' })
    expect(printing.tid('jobs-queue-hint').text()).toBe('Waits for Start, after this print')
    expect(printing.tid('jobs-queue-start').attributes('disabled')).toBeDefined()
    printing.w.destroy()
  })

  it.each([{ automatic: true }, { queueState: 'ready' }])('a printer that goes on by itself is warned about: %o', opts => {
    const { tid, w } = show({ state: 'printing', ...opts })
    expect(tid('jobs-queue-automatic').text()).toContain('This printer starts the next print by itself, even with the last one still on the plate.')
    expect(tid('jobs-queue-hint').text()).toBe('')
    w.destroy()
  })
})

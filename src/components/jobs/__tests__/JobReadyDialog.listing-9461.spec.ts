import { shallowMount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'
import JobReadyDialog from '../JobReadyDialog.vue'
import { SocketActions } from '@/api/socketActions'
import { JOBS_LIST_TIMEOUT_MS } from '@/mixins/jobs'

/** A store whose directory listing can arrive late; anything else it is asked for is undefined. */
function mountDialog () {
  const held = Vue.observable({ dir: undefined as unknown[] | undefined })
  const loose = (target: Record<string, unknown>) => new Proxy(target, { get: (t, k) => (k in t ? t[k as string] : undefined) })
  const getters = loose({
    'files/getDirectory': (path: string) => (path === 'gcodes' ? held.dir : undefined),
    'socket/getConnectionState': true,
    'printer/getPrinterState': 'ready'
  })
  const wrapper = shallowMount(JobReadyDialog as any, {
    mocks: { $store: { state: loose({ printer: loose({ printer: {} }), config: loose({}) }), getters, dispatch: vi.fn(), commit: vi.fn() } },
    stubs: { 'v-dialog': { template: '<div><slot /></div>' } }
  })
  return { wrapper, held }
}

describe('the print-job menu never spins forever (KAN-9461)', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

  it('a timeout shows the error with Try again; a late empty listing then shows the empty state, not the error', async () => {
    vi.spyOn(SocketActions, 'serverFilesGetDirectory').mockReturnValue(new Promise(() => {}))
    const { wrapper, held } = mountDialog()
    const vm = wrapper.vm as any
    vm.showJob('part.gcode')
    await vm.$nextTick()
    expect(wrapper.find('[data-tid="job-ready-error"]').exists()).toBe(false)
    await vi.advanceTimersByTimeAsync(JOBS_LIST_TIMEOUT_MS + 1)
    expect(wrapper.find('[data-tid="job-ready-error"]').text()).toContain("Couldn't load the file list")
    expect(wrapper.find('[data-tid="job-ready-retry"]').exists()).toBe(true)

    held.dir = []
    await vm.$nextTick()
    await vm.$nextTick()
    expect(wrapper.find('[data-tid="job-ready-error"]').exists()).toBe(false)
    expect(wrapper.find('[data-tid="job-ready-empty"]').text()).toContain('No G-code on the printer yet')
  })

  it('a late listing without the file says it is not on the printer', async () => {
    vi.spyOn(SocketActions, 'serverFilesGetDirectory').mockReturnValue(new Promise(() => {}))
    const { wrapper, held } = mountDialog()
    const vm = wrapper.vm as any
    vm.showJob('part.gcode')
    await vi.advanceTimersByTimeAsync(JOBS_LIST_TIMEOUT_MS + 1)
    held.dir = [{ type: 'file', filename: 'other.gcode', path: '' }]
    await vm.$nextTick()
    await vm.$nextTick()
    expect(wrapper.find('[data-tid="job-ready-error"]').exists()).toBe(false)
    expect(wrapper.find('[data-tid="job-ready-empty"]').text()).toContain('not on the printer')
  })
})

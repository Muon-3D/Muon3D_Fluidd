import Vue from 'vue'
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import OverviewStage from '@/components/overview/OverviewStage.vue'
import { resetSocket, tileMount, tileStore } from './fixture'

vi.mock('@/api/socketActions', async () => ({ SocketActions: (await import('./fixture')).socket }))
afterEach(() => resetSocket())

const stage = (store: ReturnType<typeof tileStore>) => mount(OverviewStage as any, tileMount(store, { stubs: { ...tileMount(store).stubs, 'm1-live': true } }))

describe('OverviewStage busy vs printing (KAN-9227)', () => {
  it('busy (homing, a macro) is an idle stage with no Printing badge, thumbnail or chips of a print', () => {
    const store = tileStore()
    Vue.set(store.getters, 'printer/getPrinterState', 'busy')
    const w = stage(store)
    const vm = w.vm as unknown as { stageState: string, badge: string | null }
    // The M1 keeps the person's part through busy by itself (M1Parts.busyHere), so the stage state is a real print only.
    expect(vm.stageState).toBe('idle')
    expect(w.find('.ov-stage__part').exists()).toBe(false)
    expect((w.vm as unknown as { chips: string[] }).chips).not.toContain('Printing')
    expect(vm.badge ?? '').not.toMatch(/printing|live/i)
    w.destroy()
  })

  it('a real print is the printing stage', () => {
    const w = stage(tileStore({ printing: true }))
    expect((w.vm as unknown as { stageState: string }).stageState).toBe('printing')
    w.destroy()
  })
})

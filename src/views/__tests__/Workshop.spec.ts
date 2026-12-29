import Vue from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import Workshop from '../Workshop.vue'
import { designWork } from '@/services/suite/design-bridge'

const route = Vue.observable({ name: 'Design', params: { printer: 'walnut-1' } })
const stubs = { DesignView: { template: '<div data-test="design" />' }, SliceRoute: { template: '<div data-test="slice" />' } }
const mountAt = (name: string, confirm = vi.fn()) => {
  route.name = name
  const push = vi.fn(async () => {})
  const w = shallowMount(Workshop, { stubs, mocks: { $route: route, $router: { push }, $confirm: confirm } })
  return { w, push, vm: w.vm as any }
}
afterEach(() => { designWork.unsaved = false; designWork.sliced = null; designWork.open = null })

describe('Design and Slice on one page (KAN-14840)', () => {
  it('keeps both once seen, so going from one to the other loses nothing', async () => {
    const { w } = mountAt('Design')
    expect(w.find('[data-test="slice"]').exists()).toBe(false)
    const design = w.find('[data-test="design"]').element
    route.name = 'Slice'
    await w.vm.$nextTick()
    expect(w.find('[data-test="design"]').element).toBe(design)
    expect((design.parentElement as HTMLElement).style.display).toBe('none')
    route.name = 'Design'
    await w.vm.$nextTick()
    expect(w.find('[data-test="slice"]').exists()).toBe(true)
  })

  it('offers Edit in Design on Slice only for a part that came from Design', async () => {
    const { w, push } = mountAt('Slice')
    expect(w.find('[data-tid="edit-in-design"]').exists()).toBe(false)
    designWork.sliced = { part: 'abc', name: 'Box.3mf' }
    await w.vm.$nextTick()
    await w.find('[data-tid="edit-in-design"]').trigger('click')
    expect(designWork.open).toBe('abc')
    expect(push).toHaveBeenCalledWith('/walnut-1/design')
  })

  it('asks before leaving only for what would be lost', async () => {
    const confirm = vi.fn(async () => false)
    const { vm } = mountAt('Design', confirm)
    const next = vi.fn()
    await vm.leave({ name: 'Slice' }, next)
    await vm.leave({ name: 'Jobs' }, next)
    expect(next.mock.calls).toEqual([[], []])
    designWork.unsaved = true
    next.mockClear()
    await vm.leave({ name: 'Slice' }, next)
    await vm.leave({ name: 'Jobs' }, next)
    expect(confirm).toHaveBeenCalledOnce()
    expect(next.mock.calls).toEqual([[], [false]])
  })
})

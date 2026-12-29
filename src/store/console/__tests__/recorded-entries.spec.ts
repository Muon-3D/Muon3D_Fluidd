import Vue from 'vue'
import { expect, it, vi } from 'vitest'
import { Globals } from '@/globals'
import { defaultState } from '../state'
import { mutations } from '../mutations'
import type { ConsoleEntry } from '../types'

const reactiveFields = (entry: object) => Object.values(Object.getOwnPropertyDescriptors(entry)).filter(p => p.get).length

it('keeps the log reactive without turning fields on recorded lines into getters', async () => {
  const state = Vue.observable(defaultState())
  const vm = new Vue()
  const changed = vi.fn()
  vm.$watch(() => state.console, changed, { deep: true })
  try {
    const count = Globals.CONSOLE_HISTORY_RETENTION
    const lines: ConsoleEntry[] = Array.from({ length: count }, (_, id) => ({ id, time: id, type: 'response', message: 'ok' }))
    mutations.setAllEntries(state, lines)
    await vm.$nextTick()
    expect(changed).toHaveBeenCalledOnce()
    expect(state.console).toHaveLength(count)
    expect(state.console.reduce((n, line) => n + reactiveFields(line), 0)).toBe(0)
    expect(state.console.every(Object.isFrozen)).toBe(true)
    expect(Object.isFrozen(lines[0])).toBe(false)
    mutations.setConsoleEntry(state, { type: 'command', message: 'next' })
    await vm.$nextTick()
    expect(changed).toHaveBeenCalledTimes(2)
    expect(state.console).toHaveLength(count)
    expect(state.console[0].id).toBe(1)
    expect(state.console[count - 1]).toEqual({ id: count + 1, type: 'command', message: 'next' })
    expect(Object.isFrozen(state.console[count - 1])).toBe(true)
    mutations.setReset(state)
    await vm.$nextTick()
    expect(changed).toHaveBeenCalledTimes(3)
    expect(state.console).toEqual([])
  } finally {
    vm.$destroy()
  }
})

it('publishes new help as a whole and leaves the incoming dictionary alone', async () => {
  const state = Vue.observable(defaultState())
  const vm = new Vue()
  const changed = vi.fn()
  vm.$watch(() => state.gcodeHelp, changed)
  try {
    const first = { HELP: 'first' }
    mutations.setGcodeHelp(state, first)
    await vm.$nextTick()
    expect(reactiveFields(state.gcodeHelp)).toBe(0)
    expect(Object.isFrozen(first)).toBe(false)
    mutations.setGcodeHelp(state, { HELP: 'second' })
    await vm.$nextTick()
    expect(changed).toHaveBeenCalledTimes(2)
    expect(state.gcodeHelp).toEqual({ HELP: 'second' })
  } finally {
    vm.$destroy()
  }
})

it('renders frozen history and appended lines through the console virtual scroller', async () => {
  const { mount } = await import('@vue/test-utils')
  const { default: Console } = await import('@/components/widgets/console/Console.vue')
  const { DynamicScrollerItem } = await import('@/util/list-scroller')
  const state = Vue.observable(defaultState())
  state.autoScroll = false
  mutations.setAllEntries(state, [{ id: 1, type: 'response', message: 'first', time: 0 }])
  const general = Vue.observable({ flipConsoleLayout: false })
  const $store = { state: { console: state, config: { uiSettings: { general } } }, getters: {} }
  vi.stubGlobal('IntersectionObserver', class {
    observe () {}
    unobserve () {}
    disconnect () {}
  })
  const wrapper = mount(Console, {
    propsData: { items: state.console },
    mocks: { $store },
    stubs: { ConsoleCommand: true, VCard: true, VLayout: true }
  })
  try {
    const rows = () => wrapper.findAllComponents(DynamicScrollerItem).wrappers.map(row => row.props('item'))
    await vi.waitFor(() => expect(wrapper.text()).toContain('first'))
    expect(rows()[0]).toBe(state.console[0])
    expect(Object.isFrozen(rows()[0])).toBe(true)
    mutations.setConsoleEntry(state, { type: 'response', message: 'second' })
    await vi.waitFor(() => expect(wrapper.text()).toContain('second'))
    expect(rows()[1]).toBe(state.console[1])
    expect(Object.isFrozen(rows()[1])).toBe(true)
    general.flipConsoleLayout = true
    await vi.waitFor(() => expect(wrapper.get('[data-index="0"]').text()).toContain('second'))
    expect(wrapper.get('[data-index="1"]').text()).toContain('first')
  } finally {
    wrapper.destroy()
    vi.unstubAllGlobals()
  }
})

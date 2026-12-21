import Vue from 'vue'
import { shallowMount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import PrintWatchHandoff from '../PrintWatchHandoff.vue'

const printer = 'a'.repeat(64)
const item = 'a73911ac-5e89-4e9c-9090-17edb2b8ef1d'
const mocks = vi.hoisted(() => ({
  state: { account: { id: 'fixture-owner' } },
  list: vi.fn(),
  refresh: vi.fn(async () => {})
}))

vi.mock('@/services/muon-cloud/state', () => ({ cloudState: mocks.state, refreshPrinters: mocks.refresh }))
vi.mock('@/services/printer-pages', () => ({ knownPrinters: mocks.list }))

function open (query: Record<string, unknown>) {
  const replace = vi.fn(async () => {})
  const wrapper = shallowMount(PrintWatchHandoff, {
    mocks: { $route: { fullPath: '/print/watch', query }, $router: { replace } },
    stubs: ['router-link']
  })
  return { wrapper, replace }
}

beforeEach(() => {
  mocks.refresh.mockClear()
  mocks.list.mockReturnValue([{ kind: 'cloud', slug: 'walnut-1234', printerId: printer }])
})

describe('Control print monitor entry', () => {
  it('opens the exact live printer with the uploaded Library source id', async () => {
    const { wrapper, replace } = open({ printer, library: item })
    await vi.waitFor(() => {
      expect(replace).toHaveBeenCalledWith(`/walnut-1234/control?watch=1&library=${item}`)
    })
    expect(mocks.refresh).toHaveBeenCalled()
    wrapper.destroy()
  })

  it('keeps an unavailable printer on the handoff even with a valid owner selector', async () => {
    const { wrapper, replace } = open({ printer: 'b'.repeat(64), library: item })
    await Vue.nextTick()
    await vi.waitFor(() => {
      expect(wrapper.get('[role="status"]').text()).toBe('This printer is unavailable to your account.')
    })
    expect(replace).not.toHaveBeenCalled()
    wrapper.destroy()
  })
})

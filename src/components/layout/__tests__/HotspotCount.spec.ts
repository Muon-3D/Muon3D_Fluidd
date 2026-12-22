import { enableAutoDestroy, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import HotspotCount from '../HotspotCount.vue'
import { hotspotState, normalizeStations } from '@/services/hotspot/model'

vi.mock('@/services/hotspot/poller', () => ({
  startHotspotPoll: () => () => undefined
}))

vi.mock('@/services/printer-pages', () => ({
  activeSlug: () => 'boxwood-367a'
}))

enableAutoDestroy(afterEach)

afterEach(() => {
  hotspotState.stations = null
})

const mountCount = (push: ReturnType<typeof vi.fn>) => mount(HotspotCount, {
  mocks: {
    $route: { fullPath: '/boxwood-367a', path: '/boxwood-367a' },
    $router: { push }
  }
})

describe('HotspotCount (KAN-9222)', () => {
  it('is a button with an accessible name, and opens the hotspot card in Wi-Fi and network settings', async () => {
    hotspotState.stations = normalizeStations({ up: true, count: 2, auto_off_at: null })
    const push = vi.fn().mockResolvedValue(undefined)
    const wrapper = mountCount(push)

    const button = wrapper.find('button[data-tid="hotspot-count"]')
    expect(button.exists()).toBe(true)
    expect(button.attributes('aria-label')).toBe("2 devices on the printer's hotspot")
    expect(button.text()).toContain('2')

    await button.trigger('click')
    expect(push).toHaveBeenCalledWith('/boxwood-367a/wifi#hotspot')
  })

  it('shows nothing when nobody is on the hotspot', () => {
    hotspotState.stations = normalizeStations({ up: true, count: 0, auto_off_at: null })
    expect(mountCount(vi.fn()).find('[data-tid="hotspot-count"]').exists()).toBe(false)
  })
})

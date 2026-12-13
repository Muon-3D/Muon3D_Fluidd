/**
 * KAN-9889: the page banner is the hanging contours under the bar on every Control page. The still follows
 * the theme, nothing is fetched before the page is idle, and once idle the mounted scene is the pinned
 * hanging-contours banner (family=banner, scene=contours, step=show, crop=viewport).
 */
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import ControlBanner from '../ControlBanner.vue'
import { registerScenesOnce } from '@/services/scenes/banner-scene'

vi.mock('@/services/scenes/banner-scene', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/scenes/banner-scene')>()
  return { ...actual, registerScenesOnce: vi.fn(async () => {}) }
})

function mountBanner (isDark: boolean) {
  return mount(ControlBanner as any, {
    mocks: { $store: { state: { config: { uiSettings: { theme: { isDark } } } } } }
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.mocked(registerScenesOnce).mockClear()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('ControlBanner', () => {
  it('reserves its box and fetches nothing before the page is idle', async () => {
    const wrapper = mountBanner(true)
    expect(wrapper.find('[data-tid="control-banner"]').exists()).toBe(true)
    expect(wrapper.find('[data-tid="control-banner-still"]').exists()).toBe(false)
    expect(vi.mocked(registerScenesOnce)).not.toHaveBeenCalled()
    wrapper.destroy()
  })

  it('shows the dark still first, then mounts the hanging-contours scene when idle', async () => {
    const wrapper = mountBanner(true)
    await vi.advanceTimersByTimeAsync(250)
    await wrapper.vm.$nextTick()
    await vi.advanceTimersByTimeAsync(0)

    const still = wrapper.find('[data-tid="control-banner-still"]')
    expect(still.exists()).toBe(true)
    expect(still.attributes('src')).toBe('/vendor/muon3d-scenes/stills/contours/banner-show-dark.webp')

    const scene = wrapper.element.querySelector('muon-scene.control-banner__live')
    expect(scene).not.toBeNull()
    expect(scene!.getAttribute('family')).toBe('banner')
    expect(scene!.getAttribute('scene')).toBe('contours')
    expect(scene!.getAttribute('step')).toBe('show')
    expect(scene!.getAttribute('crop')).toBe('viewport')
    wrapper.destroy()
  })

  it('shows the light still in the light theme', async () => {
    const wrapper = mountBanner(false)
    await vi.advanceTimersByTimeAsync(250)
    await wrapper.vm.$nextTick()

    const still = wrapper.find('[data-tid="control-banner-still"]')
    expect(still.exists()).toBe(true)
    expect(still.attributes('src')).toBe('/vendor/muon3d-scenes/stills/contours/banner-show-light.webp')
    wrapper.destroy()
  })
})

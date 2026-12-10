import { afterEach, describe, expect, it, vi } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import FoundBanner from '../FoundBanner.vue'

afterEach(() => { vi.useRealTimers() })

describe('the Found over Wi-Fi banner (frame 2.14)', () => {
  it('says it is looking and counts the printers that answered', async () => {
    const w = shallowMount(FoundBanner, { propsData: { count: 2, since: Date.now() } })
    expect(w.text()).toContain('Looking for M1 printers on this network…')
    expect(w.find('[data-tid="found-banner-count"]').text()).toBe('2 answered so far. Printers appear here as they answer.')
    await w.setProps({ count: 1 })
    expect(w.find('[data-tid="found-banner-count"]').text()).toContain('1 answered so far')
    w.destroy()
  })

  it('counts the seconds since the search began, from this device’s clock', async () => {
    vi.useFakeTimers()
    const start = Date.now()
    const w = shallowMount(FoundBanner, { propsData: { count: 0, since: start, network: '192.168.1.0/24' } })
    expect(w.find('[data-tid="found-banner-time"]').text()).toBe('192.168.1.0/24 · 0 s')
    vi.advanceTimersByTime(6000)
    await w.vm.$nextTick()
    expect(w.find('[data-tid="found-banner-time"]').text()).toContain('6 s')
    w.destroy()
  })

  it('needs nothing typed: Add by address is the only control, and it asks for the address dialog', async () => {
    const w = shallowMount(FoundBanner, { propsData: { count: 0 } })
    expect(w.findAll('input')).toHaveLength(0)
    await w.find('[data-tid="found-banner-address"]').trigger('click')
    expect(w.emitted('address')).toHaveLength(1)
    w.destroy()
  })
})

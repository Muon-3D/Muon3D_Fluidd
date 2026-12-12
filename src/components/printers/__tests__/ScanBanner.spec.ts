import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import ScanBanner from '../ScanBanner.vue'

const mountBanner = (propsData: Record<string, unknown> = {}) => mount(ScanBanner, {
  propsData,
  stubs: { 'frame-icon': true }
})

describe('the scan banner (storyboard 2.14)', () => {
  afterEach(() => { vi.useRealTimers() })

  it('says it is looking for M1 printers, and that printers appear as they answer', () => {
    const w = mountBanner()
    expect(w.find('[data-tid="scan-banner"]').exists()).toBe(true)
    expect(w.text()).toContain('Looking for M1 printers on this network…')
    expect(w.text()).toContain('Printers appear here as they answer.')
    expect(w.text()).not.toContain('answered so far')
    expect(w.find('[data-tid="scan-banner-address"]').text()).toBe('Add by address')
  })

  it('counts how many have answered so far', () => {
    const w = mountBanner({ count: 2 })
    expect(w.text()).toContain('2 answered so far. Printers appear here as they answer.')
  })

  it('shows the network being swept and how long the scan has run', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-11T10:00:06'))
    const startedAt = new Date('2026-12-11T10:00:00').getTime()
    const w = mountBanner({ network: '192.168.1.x', startedAt })
    expect(w.find('.scan-banner__detail').text()).toBe('192.168.1.x · 6 s')
  })

  it('opens the address dialog by emitting address', async () => {
    const w = mountBanner()
    await w.find('[data-tid="scan-banner-address"]').trigger('click')
    expect(w.emitted('address')).toHaveLength(1)
  })
})

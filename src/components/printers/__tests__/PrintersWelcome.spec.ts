import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import PrintersWelcome from '../PrintersWelcome.vue'
import { GENERIC_SCAN_NETWORK, formatScanNetwork } from '@/services/muon-cloud/scan-network'

const welcome = (propsData: Record<string, unknown> = {}) => mount(PrintersWelcome, {
  propsData: { connecting: false, ...propsData },
  stubs: { 'v-progress-circular': true, 'frame-icon': true }
})

describe('PrintersWelcome search network label (KAN-14838)', () => {
  it('omits the greyed label when searching with the generic placeholder', () => {
    const w = welcome({ searching: true, network: GENERIC_SCAN_NETWORK })
    expect(w.find('.welcome__search-text').text()).toBe('Looking on this network…')
    expect(w.find('.welcome__search-text .dim').exists()).toBe(false)
    w.destroy()
  })

  it('omits the greyed label when the generic placeholder includes progress counts', () => {
    const w = welcome({ searching: true, network: formatScanNetwork(GENERIC_SCAN_NETWORK, 12, 254) })
    expect(w.find('.welcome__search-text').text()).toBe('Looking on this network…')
    expect(w.find('.welcome__search-text .dim').exists()).toBe(false)
    w.destroy()
  })

  it('omits the greyed label on the idle line when given the generic placeholder', () => {
    const w = welcome({ searching: false, network: GENERIC_SCAN_NETWORK })
    expect(w.find('.welcome__search-text').text()).toBe('Nothing found on this network yet.')
    expect(w.find('.welcome__search-text .dim').exists()).toBe(false)
    w.destroy()
  })

  it.each([
    '192.168.1.x',
    formatScanNetwork('192.168.1.x', 12, 254),
    'Workshop Wi-Fi'
  ])('shows the greyed label while searching a real network or range (%s)', network => {
    const w = welcome({ searching: true, network })
    expect(w.find('.welcome__search-text').text()).toContain('Looking on this network…')
    expect(w.find('.welcome__search-text .dim').text()).toBe(network)
    w.destroy()
  })

  it('shows the greyed label on the idle line for a real network range', () => {
    const w = welcome({ searching: false, network: '192.168.1.x' })
    expect(w.find('.welcome__search-text').text()).toContain('Nothing found on this network yet.')
    expect(w.find('.welcome__search-text .dim').text()).toBe('192.168.1.x')
    w.destroy()
  })

  it('shows no greyed label when network is empty', () => {
    for (const searching of [true, false]) {
      const w = welcome({ searching, network: '' })
      expect(w.find('.welcome__search-text .dim').exists()).toBe(false)
      w.destroy()
    }
  })
})

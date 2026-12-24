import { shallowMount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import Wifi from '../Wifi.vue'
import { panelStore, panelStubs, waits } from '@/components/control/__tests__/panel-fixture'

vi.mock('@/services/printer-pages', () => ({ isForeignSlug: () => false, isActiveSlug: () => true, activeSlug: () => 'hazel', knownPrinters: () => [] }))

describe('the Wi-Fi page\'s route pill (KAN-12955)', () => {
  it.each([[true, 'Connected locally', false], [false, 'Not connected', true]])('socket up %s: says %s, icon grey %s', (up, words, grey) => {
    const store = panelStore()
    store.getters['socket/getConnectionState'] = up
    const page = shallowMount(Wifi, {
      mocks: { $store: store, $waits: waits, $route: { params: { printer: 'hazel' }, path: '/' }, $vuetify: { breakpoint: {} } },
      computed: { isMobileViewport: () => false },
      stubs: panelStubs
    })
    expect(page.find('[data-tid="wifi-route-pill"]').text()).toBe(words)
    expect(page.find('[data-tid="wifi-route-icon"]').classes('wifi-route__icon--dim')).toBe(grey)
    page.destroy()
  })
})

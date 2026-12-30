import { shallowMount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import SetupLine from '../SetupLine.vue'
import { isActiveSlug } from '@/services/printer-pages'
import { notePrinterNotYet, printerIsReady } from '@/services/muon-setup/waiting'

vi.mock('@/services/printer-pages', () => ({ isActiveSlug: vi.fn() }))

it('shows the line only on the active printer page', () => {
  const apiUrl = window.location.origin
  notePrinterNotYet(apiUrl, 'setup_not_finished')
  for (const active of [true, false]) {
    vi.mocked(isActiveSlug).mockReturnValue(active)
    const wrapper = shallowMount(SetupLine, {
      mocks: { $route: { params: { printer: location.pathname } }, $store: { state: { config: { apiUrl } }, getters: {} }, $t: String },
      stubs: ['router-link']
    })
    expect(wrapper.find('[data-tid="setup-line"]').exists()).toBe(active)
    wrapper.destroy()
  }
  printerIsReady(apiUrl)
})

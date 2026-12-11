import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import FindPrinterPopup from '../FindPrinterPopup.vue'

describe('printer discovery popup', () => {
  it('offers another search when the network search comes back empty', async () => {
    const wrapper = mount(FindPrinterPopup, {
      propsData: { value: true, searching: true, found: [] },
      mocks: { $vuetify: { breakpoint: { xsOnly: true } } },
      stubs: ['v-dialog', 'v-progress-circular']
    })

    try {
      const status = wrapper.find('[data-tid="find-status"]')
      expect(wrapper.find('h2').text()).toBe("Don't see your printer?")
      expect(wrapper.find('.find__intro').text()).toBe('Control looks for M1 printers over Bluetooth and on this network. Work down the list, then search again.')
      expect(status.attributes('data-phase')).toBe('searching')
      expect(wrapper.find('[data-tid="find-search-again"]').exists()).toBe(false)

      await wrapper.setProps({ searching: false })
      expect(status.attributes('data-phase')).toBe('nothing')
      expect(wrapper.find('[data-tid="find-found"]').exists()).toBe(false)
      await wrapper.find('[data-tid="find-search-again"]').trigger('click')
      expect(wrapper.emitted('search')).toHaveLength(1)
      expect(status.attributes('data-phase')).toBe('searching')

      const back = wrapper.find('[data-tid="find-close"]')
      expect(back.text()).toBe('‹ Printers')
      await back.trigger('click')
      expect(wrapper.emitted('input')).toEqual([[false]])
    } finally {
      wrapper.destroy()
    }
  })
})

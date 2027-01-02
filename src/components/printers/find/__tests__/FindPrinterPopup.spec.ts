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
      expect(wrapper.find('.find__intro').text()).toBe('Muon3D Print looks for M1 printers over Bluetooth and on this network. Work down the list, then search again.')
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

  it('KAN-14152: opening it looks around, but only a press goes through the whole network', async () => {
    const wrapper = mount(FindPrinterPopup, {
      propsData: { value: true, searching: false, found: [], whole: true },
      mocks: { $vuetify: { breakpoint: { xsOnly: true } } },
      stubs: ['v-dialog', 'v-progress-circular']
    })
    try {
      expect(wrapper.emitted('look')).toHaveLength(1)
      expect(wrapper.emitted('search')).toBeUndefined()
      await wrapper.setProps({ searching: true })
      await wrapper.setProps({ searching: false, unfinished: 'This printer hears no others nearby.' })
      expect(wrapper.find('[data-tid="find-status"]').text()).toContain('This printer hears no others nearby.')
      const press = wrapper.find('[data-tid="find-search-again"]')
      expect(press.text()).toBe('Search the whole network')
      await press.trigger('click')
      expect(wrapper.emitted('search')).toHaveLength(1)
    } finally {
      wrapper.destroy()
    }
  })
})

// KAN-14831: the summary above the result must not contradict the printer.
it('KAN-14831: a listing alone never claims this network in search', () => {
  const found = [{ key: 'candidate', name: 'M1', detail: 'Not reachable from here', unconfirmed: true }]
  const w = mount(FindPrinterPopup, {
    propsData: { value: true, found },
    mocks: { $vuetify: { breakpoint: { xsOnly: true } } },
    stubs: ['v-dialog', 'v-progress-circular']
  })
  expect(w.get('[data-tid=find-status]').text()).not.toContain('On this network')
  expect(w.get('[data-tid=find-found]').text()).toContain(found[0].detail)
  w.destroy()
})

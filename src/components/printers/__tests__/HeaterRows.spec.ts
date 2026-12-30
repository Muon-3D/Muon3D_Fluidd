import { shallowMount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import HomeListRow from '../HomeListRow.vue'

it('shows both heaters as text in the temperature column and on narrow screens', () => {
  const heaterLines = ['Nozzle 51° Cooling', 'Bed — Unknown']
  const tile = { key: 'a', name: 'A', state: 'ready', entry: { saved: [] }, temps: { nozzle: 51, bed: null }, heaterLines }
  const w = shallowMount(HomeListRow, { propsData: { tile, actions: [], menuContext: {}, facts: {}, href: '/' } })
  for (const line of heaterLines) {
    expect(w.find('.hrow__heat').text()).toContain(line)
    expect(w.find('.hrow__printer').text()).toContain(line)
  }
  w.destroy()
})

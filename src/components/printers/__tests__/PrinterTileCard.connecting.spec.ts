import { describe, expect, it } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import PrinterTileCard from '../PrinterTileCard.vue'

const tile = { key: 'cloud:walnut', name: 'Walnut', state: 'ready', label: 'Ready', detail: 'Idle', entry: {} } as never

const mount = (busy: boolean) => shallowMount(PrinterTileCard, {
  propsData: { tile, busy },
  stubs: { 'v-progress-circular': true, 'v-menu': true, 'v-list': true, 'v-list-item': true, 'v-list-item-title': true }
})

describe('a card while its printer opens (I-129)', () => {
  it('says Connecting… with a spinner while its open is in flight', () => {
    const w = mount(true)
    expect(w.text()).toContain('Connecting…')
    expect(w.find('v-progress-circular-stub').exists()).toBe(true)
  })

  it('drops it when the open is over', () => {
    const w = mount(false)
    expect(w.text()).not.toContain('Connecting…')
    expect(w.find('v-progress-circular-stub').exists()).toBe(false)
  })
})

it.each([true, false])('shows both heater states on a card, selectable=%s', selectable => {
  const heaterLines = ['Nozzle — Unknown', 'Bed 55° Cooling']
  const w = shallowMount(PrinterTileCard, { propsData: { tile: Object.assign({}, tile, { heaterLines }), selectable } })
  for (const line of heaterLines) expect(w.text()).toContain(line)
  w.destroy()
})

import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import NearbyEmptyHint from '../NearbyEmptyHint.vue'

const hint = (propsData: Record<string, unknown>) => mount(NearbyEmptyHint, { propsData: { secure: true, checked: true, count: 0, ...propsData } })

describe('the empty nearby list on the hosted page (KAN-9478)', () => {
  it('signed out: says so, and offers Sign in and Add printer', async () => {
    const w = hint({ signedIn: false })
    const line = w.find('[data-tid="nearby-empty"]')
    expect(line.text()).toContain('No printers found on this network right now.')
    expect(line.text()).toContain('to see your printers, or open a printer by the address on its screen')
    await w.find('[data-tid="nearby-sign-in"]').trigger('click')
    await w.find('[data-tid="nearby-add"]').trigger('click')
    expect(w.emitted('sign-in')).toHaveLength(1)
    expect(w.emitted('address')).toHaveLength(1)
  })

  it('signed in: the short line only, no actions', () => {
    const w = hint({ signedIn: true })
    expect(w.find('[data-tid="nearby-empty"]').text()).toBe('No other printers found on this network right now.')
    expect(w.find('button').exists()).toBe(false)
  })

  it('shows nothing when printers were found, or the list is not read yet', () => {
    expect(hint({ count: 2 }).find('[data-tid="nearby-empty"]').exists()).toBe(false)
    expect(hint({ checked: false }).find('[data-tid="nearby-empty"]').exists()).toBe(false)
  })

  it("shows nothing on a printer's own http page", () => {
    expect(hint({ secure: false }).find('[data-tid="nearby-empty"]').exists()).toBe(false)
  })
})

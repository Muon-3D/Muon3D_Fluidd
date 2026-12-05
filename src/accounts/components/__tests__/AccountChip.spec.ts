import { mount } from '@vue/test-utils'
import type { ComponentOptions } from 'vue'
import type Vue from 'vue'
import { describe, expect, it } from 'vitest'
import AccountChip from '../AccountChip.vue'

const email = 'a'.repeat(48) + '@example.com'

function mountChip (address = email, masked = false) {
  return mount(AccountChip as unknown as ComponentOptions<Vue>, { propsData: { email: address, masked } })
}

describe('AccountChip', () => {
  it('full email always', () => {
    const chip = mountChip()
    expect(chip.text()).toContain(email)
  })

  it('Change label names the email', async () => {
    const chip = mountChip()
    const change = chip.get(`button[aria-label="Change email (${email})"]`)
    expect(change.text()).toBe('Change')
    await change.trigger('click')
    expect(chip.emitted('change')).toHaveLength(1)
  })

  it('masked has no Change', () => {
    const chip = mountChip('j•••@example.com', true)
    expect(chip.text()).toContain('j•••@example.com')
    expect(chip.find('button').exists()).toBe(false)
  })
})

import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import AuthField from '../AuthField.vue'

it('keeps a passed aria-describedby next to its own error and hint ids', () => {
  const wrapper = mount(AuthField as unknown as ComponentOptions<Vue>, {
    propsData: { id: 'f', label: 'Password', error: 'Bad', hint: 'Hint' },
    attrs: { 'aria-describedby': 'meter' }
  })
  expect(wrapper.find('input').attributes('aria-describedby')).toBe('f-error f-hint meter')
})

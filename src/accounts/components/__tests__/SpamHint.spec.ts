import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import SpamHint, { SPAM_HINT } from '../SpamHint.vue'

it('says the same short line everywhere', () => {
  const wrapper = mount(SpamHint as unknown as ComponentOptions<Vue>)
  expect(wrapper.text()).toBe("Can't find it? Check your spam or junk folder.")
  expect(SPAM_HINT).toBe(wrapper.text())
})

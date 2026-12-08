import { mount } from '@vue/test-utils'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import { expect, it } from 'vitest'
import BackButton from '../BackButton.vue'

it('renders Back with a chevron icon and emits click', async () => {
  const wrapper = mount(BackButton as unknown as ComponentOptions<Vue>)
  try {
    expect(wrapper.text().trim()).toBe('Back')
    expect(wrapper.find('svg path').exists()).toBe(true)
    await wrapper.find('button').trigger('click')
    expect(wrapper.emitted('click')).toHaveLength(1)
  } finally {
    wrapper.destroy()
  }
})

it('does not emit click when disabled', async () => {
  const wrapper = mount(BackButton as unknown as ComponentOptions<Vue>, {
    propsData: { disabled: true }
  })
  try {
    await wrapper.find('button').trigger('click')
    expect(wrapper.emitted('click')).toBeUndefined()
  } finally {
    wrapper.destroy()
  }
})

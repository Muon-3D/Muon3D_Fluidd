import { mount } from '@vue/test-utils'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import AuthLayout from '../AuthLayout.vue'

afterEach(() => {
  vi.restoreAllMocks()
})

it('does not scale the form side: no --auth-scale, no resize listener, no inline zoom', () => {
  const addSpy = vi.spyOn(window, 'addEventListener')
  const wrapper = mount(AuthLayout as unknown as ComponentOptions<Vue>, { stubs: ['ArtPanel'] })
  try {
    expect((wrapper.element as HTMLElement).style.getPropertyValue('--auth-scale')).toBe('')
    expect(addSpy.mock.calls.some(call => (call[0] as string) === 'resize')).toBe(false)
  } finally {
    wrapper.destroy()
  }
})

it('renders the slot between the wordmark and the footer links, with no step label', () => {
  const wrapper = mount(AuthLayout as unknown as ComponentOptions<Vue>, {
    stubs: ['ArtPanel'],
    scopedSlots: { default: '<h1 tabindex="-1">Hello</h1>' }
  })
  try {
    expect(wrapper.find('.auth-col h1').exists()).toBe(true)
    expect(wrapper.find('.auth-foot').exists()).toBe(true)
    expect(wrapper.text()).not.toMatch(/Layer 0|Step \d of 3/)
  } finally {
    wrapper.destroy()
  }
})

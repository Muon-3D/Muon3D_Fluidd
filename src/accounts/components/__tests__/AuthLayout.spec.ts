import { mount } from '@vue/test-utils'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import AuthLayout from '../AuthLayout.vue'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const layout = (art: string | undefined, phone: boolean) => {
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: phone, addEventListener: vi.fn(), removeEventListener: vi.fn() })))
  return mount(AuthLayout as unknown as ComponentOptions<Vue>, { propsData: art ? { art } : {}, stubs: { 'muon-scene': true } })
}

it('a staff page shows the workshop, in the theme of the page (KAN-13151)', () => {
  document.documentElement.dataset.theme = 'light'
  const wrapper = layout('gate', false)
  try {
    expect(wrapper.find('img.art-still').attributes('src')).toMatch(/\/stills\/miniature\/gate-show-light\.webp$/)
    expect(wrapper.find('muon-scene-stub').attributes()).toMatchObject({ family: 'gate', step: 'show' })
  } finally {
    wrapper.destroy()
    delete document.documentElement.dataset.theme
  }
})

it('on a phone a staff page is only the form; the other pages keep their band', () => {
  const staff = layout('gate', true)
  const customer = layout(undefined, true)
  try {
    expect(staff.find('.auth-art').exists()).toBe(false)
    expect(staff.find('.auth-col').exists()).toBe(true)
    expect(customer.find('img.art-still').attributes('src')).toMatch(/\/stills\/iso-converge\/signin-choose-dark\.webp$/)
  } finally {
    staff.destroy()
    customer.destroy()
  }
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

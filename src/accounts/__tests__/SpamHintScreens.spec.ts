import { mount } from '@vue/test-utils'
import { beforeEach, expect, it, vi } from 'vitest'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import LinkSentScreen from '../components/screens/LinkSentScreen.vue'
import SignUpVerify from '../views/SignUpVerify.vue'

const HINT = "Can't find it? Check your spam or junk folder."

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
})

it('sign-up verify says to check spam', () => {
  const wrapper = mount(SignUpVerify as unknown as ComponentOptions<Vue>, {
    mocks: { $route: { query: {} }, $router: { push: vi.fn() } },
    stubs: ['ArtPanel', 'router-link']
  })
  expect(wrapper.text()).toContain(HINT)
  expect(wrapper.text()).toContain('Code from your e-mail')
  expect(wrapper.findAll('.code-boxes input').length).toBe(6)
  wrapper.destroy()
})

it('the sign-in link-sent screen says to check spam', () => {
  const wrapper = mount(LinkSentScreen as unknown as ComponentOptions<Vue>, {
    propsData: { email: 'a@b.co', request: { id: 'r', expiresAt: 0 }, clientId: '', continuePath: '' },
    mocks: { $route: { query: {} }, $router: { push: vi.fn() } },
    stubs: ['ArtPanel', 'router-link']
  })
  expect(wrapper.text()).toContain(HINT)
  expect(wrapper.text()).toContain('Code from your e-mail')
  expect(wrapper.findAll('.code-boxes input').length).toBe(6)
  wrapper.destroy()
})

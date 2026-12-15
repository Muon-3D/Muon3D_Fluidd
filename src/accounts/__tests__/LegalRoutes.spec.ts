import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import App from '../App.vue'
import router from '../router'
import { clearPendingSession, getPendingSession } from '../services/session'

const documents = [
  { path: '/legal/terms', heading: 'Terms of service' },
  { path: '/legal/privacy', heading: 'Privacy notice' }
]

function mountAccounts () {
  return mount(App as unknown as ComponentOptions<Vue>, { router, stubs: ['ArtPanel'] })
}

describe('Accounts legal routes', () => {
  let wrapper: ReturnType<typeof mountAccounts> | undefined

  beforeEach(() => {
    clearPendingSession()
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ providers: [] }))))
  })

  afterEach(() => {
    wrapper?.destroy()
    wrapper = undefined
    vi.unstubAllGlobals()
    window.history.replaceState(null, '', '/')
  })

  it.each(documents)('renders $path without a session', async ({ path, heading }) => {
    expect(getPendingSession()).toBeNull()
    await router.push(path)
    wrapper = mountAccounts()

    expect(router.currentRoute.path).toBe(path)
    await vi.waitFor(() => expect(wrapper!.find('main h1').text()).toBe(heading))
    expect(wrapper.find('main').text()).toContain('Draft.')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('renders NotFound for an unknown document', async () => {
    await router.push('/legal/unknown')
    wrapper = mountAccounts()

    expect(router.currentRoute.path).toBe('/legal/unknown')
    expect(wrapper.find('h1').text()).toBe('Page not found')
  })

  it.each(documents)('opens the sign-up link to $path while signed out', async ({ path, heading }) => {
    await router.push('/signup')
    wrapper = mountAccounts()
    const link = wrapper.find(`form a[href="${path}?from=signup"]`)

    expect(link.attributes('target')).toBe('_blank')
    expect(getPendingSession()).toBeNull()
    await router.push(link.element.getAttribute('href')!)
    await wrapper.vm.$nextTick()

    expect(router.currentRoute.path).toBe(path)
    await vi.waitFor(() => expect(wrapper!.find('h1').text()).toBe(heading))
  })
})

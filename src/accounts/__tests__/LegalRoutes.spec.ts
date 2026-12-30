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

  it('offers the public Account switcher without a session request and keeps sign-up navigation', async () => {
    await router.push('/legal/terms?from=signup')
    wrapper = mountAccounts()
    await vi.waitFor(() => expect(wrapper!.find('main h1').text()).toBe('Terms of service'))
    const bar = wrapper.find('header[data-muon-bar="account"]')
    expect(bar.exists()).toBe(true)
    const selector = bar.find('[data-tid="suite-selector"]')
    expect(selector.text()).toBe('MUON3D Account')
    const signIn = bar.find('[data-tid="topbar-sign-in"]')
    expect(signIn.text()).toBe('Sign in')
    expect(bar.find('[data-tid="legal-back"]').exists()).toBe(true)
    expect(wrapper.find('.legal__wordmark').exists()).toBe(false)
    expect(wrapper.find('a[href="https://muon3d.com"]').exists()).toBe(true)
    expect(wrapper.find('a[href="https://control.muon3d.com/help"]').exists()).toBe(true)
    await selector.trigger('click')
    expect(bar.findAll('[role="menuitem"]').length).toBe(5)
    expect(bar.find('[data-tid="suite-item-admin"]').exists()).toBe(false)
    await router.push('/legal/privacy')
    await wrapper.vm.$nextTick()
    expect(bar.find('[role="menu"]').exists()).toBe(false)
    expect(bar.find('[data-tid="legal-back"]').exists()).toBe(false)
    expect(fetch).not.toHaveBeenCalled()
    expect(bar.find('[data-tid="topbar-sign-in"]').element).toBe(signIn.element)
    await signIn.trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.path).toBe('/signin'))
  })

  it('renders NotFound for an unknown document', async () => {
    await router.push('/legal/unknown')
    wrapper = mountAccounts()

    expect(router.currentRoute.path).toBe('/legal/unknown')
    expect(wrapper.find('h1').text()).toBe('Page not found')
  })

  it.each(['/legal/missing-page', '/missing'])('keeps a single public Account header and a local sign-in link on %s', async path => {
    await router.push(path)
    wrapper = mountAccounts()
    expect(wrapper.findAll('header[data-muon-bar="account"]').length).toBe(1)
    expect(wrapper.find('.not-found__wordmark').exists()).toBe(false)
    expect(wrapper.find('a[href="https://muon3d.com"]').text()).toBe('Muon3D home')
    expect(wrapper.find('main a[href="/signin"]').text()).toBe('Go to sign-in')
    await wrapper.find('[data-tid="suite-selector"]').trigger('click')
    expect(wrapper.findAll('[role="menuitem"]').length).toBe(5)
    expect(fetch).not.toHaveBeenCalled()
    await wrapper.find('[data-tid="topbar-sign-in"]').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.path).toBe('/signin'))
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

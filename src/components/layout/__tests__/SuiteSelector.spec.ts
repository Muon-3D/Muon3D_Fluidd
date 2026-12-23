import Vue from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { cloudState } from '@/services/muon-cloud/state'
import SuiteSelector from '../SuiteSelector.vue'

vi.mock('@/services/muon-cloud/state', async () => {
  const V = (await import('vue')).default
  return { cloudState: V.observable({ account: null }) }
})

function signIn (staff_role: unknown) {
  cloudState.account = { id: 'a', staff_role } as typeof cloudState.account
}

function selector (path = '/') {
  const push = vi.fn().mockResolvedValue(undefined)
  const wrapper = mount(SuiteSelector, {
    attachTo: document.body,
    mocks: { $route: { path }, $router: { push } },
    stubs: {
      FrameIcon: { props: ['name'], template: '<svg :data-icon="name" />' },
      SuiteQrCode: { props: ['value'], template: '<canvas :data-value="value" />' }
    }
  })
  const trigger = wrapper.find('[data-tid="suite-selector"]')
  const row = (id: string) => wrapper.find(`[data-tid="suite-item-${id}"]`)
  const key = (key: string) => wrapper.find('[role="menu"]').trigger('keydown', { key })
  const qr = () => wrapper.find('[data-tid="suite-app-qr"] canvas')
  return { wrapper, push, trigger, row, key, qr }
}

afterEach(() => {
  cloudState.account = null
  vi.unstubAllEnvs()
})

describe('SuiteSelector', () => {
  it('has Library as a native link and Slicer as a page of Control, reachable by keyboard', async () => {
    const { wrapper, trigger, row, key, push } = selector('/slice')
    await trigger.trigger('click')
    expect(row('slicer').attributes('aria-current')).toBe('page')
    expect(row('control').attributes('aria-current')).toBeUndefined()
    expect(document.activeElement).toBe(row('control').element)
    await key('ArrowDown')
    const library = row('library')
    expect(document.activeElement).toBe(library.element)
    expect(library.attributes()).toMatchObject({ href: 'https://library.muon3d.com', target: '_blank', rel: 'noopener', 'aria-label': 'Library, opens in a new tab' })
    await key('ArrowDown')
    expect(document.activeElement).toBe(row('slicer').element)
    expect(push).not.toHaveBeenCalled()
    await key('Escape')
    expect(document.activeElement).toBe(trigger.element)
    wrapper.destroy()
  })

  it('shows the phone link QR on hover or keyboard focus until both leave', async () => {
    const { wrapper, trigger, row, key, qr } = selector()
    await trigger.trigger('click')
    const app = row('app')
    expect(app.text()).toContain('Phone app')
    expect(qr().exists()).toBe(false)
    await app.trigger('mouseenter')
    expect(qr().attributes('data-value')).toBe('https://muon3d.com/app')
    await app.trigger('mouseleave')
    expect(qr().exists()).toBe(false)
    await key('End')
    await key('ArrowUp')
    expect(document.activeElement).toBe(app.element)
    expect(qr().attributes('data-value')).toBe('https://muon3d.com/app')
    await app.trigger('mouseenter')
    await app.trigger('mouseleave')
    expect(qr().exists()).toBe(true)
    await key('Home')
    expect(qr().exists()).toBe(false)
    // A click keeps it up: the menu stays, and nothing navigates away.
    await app.trigger('click')
    expect(qr().attributes('data-value')).toBe('https://muon3d.com/app')
    expect(app.attributes('href')).toBeUndefined()
    wrapper.destroy()
  })

  it('offers Store and follows the current staff permissions as accounts change', async () => {
    const { wrapper, trigger, row, key, push } = selector()
    await trigger.trigger('click')
    const ids = () => wrapper.findAll('[role="menuitem"]').wrappers.map(w => w.element.getAttribute('data-tid')?.slice('suite-item-'.length))
    const regular = ['control', 'library', 'slicer', 'app', 'store']
    expect(ids()).toEqual(regular)
    signIn('admin')
    await Vue.nextTick()
    expect(ids()).toEqual(['control', 'library', 'admin', 'fleet', 'observability', 'slicer', 'app', 'store'])
    const soon = row('observability')
    expect(soon.text()).toContain('Coming soon')
    expect(soon.attributes('aria-disabled')).toBe('true')
    expect(soon.attributes('href')).toBeUndefined()
    await soon.trigger('click')
    expect(push).not.toHaveBeenCalled()
    expect(row('fleet').attributes()).toMatchObject({ href: 'https://fleet.muon3d.com', target: '_blank', rel: 'noopener' })
    signIn('moderator')
    await Vue.nextTick()
    expect(ids()).toEqual(['control', 'library', 'admin', 'slicer', 'app', 'store'])
    await key('a')
    expect(document.activeElement).toBe(row('admin').element)
    expect(row('admin').attributes()).toMatchObject({ href: 'https://admin.muon3d.com', target: '_blank', rel: 'noopener' })
    await row('admin').trigger('click')
    expect(push).not.toHaveBeenCalled()
    await trigger.trigger('click')
    for (const role of [undefined, null, 'owner', true, 'staff', { role: 'admin' }]) {
      signIn(role)
      await Vue.nextTick()
      expect(ids()).toEqual(regular)
    }
    wrapper.destroy()
  })

  it('retains the Observability flag without granting access', async () => {
    vi.stubEnv('VITE_CONTROL_OBSERVABILITY_LINK', 'true')
    signIn('admin')
    const { wrapper, trigger, row } = selector()
    await trigger.trigger('click')
    expect(row('admin').attributes()).toMatchObject({ href: 'https://admin.muon3d.com', target: '_blank', rel: 'noopener' })
    expect(row('observability').attributes('href')).toBe('https://observe.muon3d.com')
    signIn('moderator')
    await Vue.nextTick()
    expect(row('observability').exists()).toBe(false)
    cloudState.account = null
    await Vue.nextTick()
    expect(row('admin').exists()).toBe(false)
    expect(row('fleet').exists()).toBe(false)
    wrapper.destroy()
  })
})

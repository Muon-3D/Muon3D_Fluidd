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
  it('uses native links for Slicer, Design and Library, reachable in order by keyboard', async () => {
    const { wrapper, trigger, row, key, push } = selector('/slice')
    await trigger.trigger('click')
    expect(row('control').attributes('aria-current')).toBe('page')
    expect(document.activeElement).toBe(row('control').element)
    for (const [name, href] of [
      ['Slicer', 'https://slicer.muon3d.com'],
      ['Design', 'https://design.muon3d.com'],
      ['Library', 'https://library.muon3d.com']
    ]) {
      await key('ArrowDown')
      const link = row(name.toLowerCase())
      expect(document.activeElement).toBe(link.element)
      expect(link.element.tagName).toBe('A')
      expect(link.attributes()).toMatchObject({ href, target: '_blank', rel: 'noopener', 'aria-label': name + ', opens in a new tab' })
      expect(link.attributes('aria-current')).toBeUndefined()
      expect(link.find('.suite-menu__external').text()).toBe('↗')
    }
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
    expect(qr().attributes('data-value')).toBe(app.attributes('href'))
    await app.trigger('mouseleave')
    expect(qr().exists()).toBe(false)
    await key('End')
    expect(document.activeElement).toBe(app.element)
    expect(qr().attributes('data-value')).toBe(app.attributes('href'))
    await app.trigger('mouseenter')
    await app.trigger('mouseleave')
    expect(qr().exists()).toBe(true)
    await key('Home')
    expect(qr().exists()).toBe(false)
    wrapper.destroy()
  })

  it('keeps Store hidden and follows the current staff permissions as accounts change', async () => {
    const { wrapper, trigger, row, key, push } = selector()
    await trigger.trigger('click')
    const ids = () => wrapper.findAll('[role="menuitem"]').wrappers.map(w => w.element.getAttribute('data-tid')?.slice('suite-item-'.length))
    const regular = ['control', 'slicer', 'design', 'library', 'app']
    expect(ids()).toEqual(regular)
    signIn('admin')
    await Vue.nextTick()
    expect(ids()).toEqual(['control', 'slicer', 'design', 'library', 'admin', 'fleet', 'app'])
    expect(row('fleet').attributes()).toMatchObject({ href: 'https://fleet.muon3d.com', target: '_blank', rel: 'noopener' })
    signIn('moderator')
    await Vue.nextTick()
    expect(ids()).toEqual(['control', 'slicer', 'design', 'library', 'admin', 'app'])
    await key('a')
    expect(document.activeElement).toBe(row('admin').element)
    await row('admin').trigger('click')
    expect(push).toHaveBeenCalledWith('/admin')
    await trigger.trigger('click')
    for (const role of [undefined, null, 'owner', true, 'staff', { role: 'admin' }]) {
      signIn(role)
      await Vue.nextTick()
      expect(ids()).toEqual(regular)
    }
    wrapper.destroy()
  })

  it('retains the Admin site and Observability flags without granting access', async () => {
    vi.stubEnv('VITE_CONTROL_OBSERVABILITY_LINK', 'true')
    vi.stubEnv('VITE_CONTROL_ADMIN_SITE_LINK', 'true')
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

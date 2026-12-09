import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import SuiteSelector from '../SuiteSelector.vue'
import { cloudState } from '@/services/muon-cloud/state'

function selector (route: { name?: string, path: string } = { name: 'Printers', path: '/' }) {
  const push = vi.fn().mockResolvedValue(undefined)
  const wrapper = mount(SuiteSelector, {
    mocks: {
      $route: route,
      $router: { push }
    },
    stubs: {
      FrameIcon: { props: ['name'], template: '<svg :data-icon="name" />' },
      SuiteQrCode: { template: '<canvas />' }
    }
  })
  return { wrapper, push }
}

describe('SuiteSelector', () => {
  it('Library is an external link to library.muon3d.com in a new tab', async () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    const { wrapper, push } = selector()

    await wrapper.find('[data-tid="suite-selector"]').trigger('click')
    const library = wrapper.find('[data-tid="suite-item-library"]')
    expect(library.exists()).toBe(true)
    expect(library.attributes('aria-label')).toBe('Library, opens in a new tab')
    expect(library.find('[data-icon="external"]').exists()).toBe(true)

    await library.trigger('click')
    expect(openSpy).toHaveBeenCalledWith('https://library.muon3d.com', '_blank', 'noopener')
    expect(push).not.toHaveBeenCalled()
    openSpy.mockRestore()
  })

  it.each([
    [{ name: 'Library (no printer)', path: '/library' }, 'control'],
    [{ name: 'Slice (no printer)', path: '/slice' }, 'control'],
    [{ name: 'Account (no printer)', path: '/account/library' }, 'control'],
    [{ name: 'Printers', path: '/' }, 'control']
  ])('marks the current product for %o as %s, never Library', async (route, currentId) => {
    const { wrapper } = selector(route)
    await wrapper.find('[data-tid="suite-selector"]').trigger('click')
    for (const id of ['control', 'slicer', 'library', 'store', 'app']) {
      const row = wrapper.find(`[data-tid="suite-item-${id}"]`)
      expect(row.attributes('aria-current')).toBe(id === currentId ? 'page' : undefined)
      expect(row.find('[data-icon="check"]').exists()).toBe(id === currentId)
    }
  })

  describe('staff products', () => {
    afterEach(() => { cloudState.account = null })

    it('an admin sees Admin and Fleet under Muon3D staff; Admin is a route, Fleet opens a new tab', async () => {
      cloudState.account = { staff_role: 'admin' } as never
      const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
      const { wrapper, push } = selector()
      await wrapper.find('[data-tid="suite-selector"]').trigger('click')
      expect(wrapper.find('[data-tid="suite-staff-group"]').exists()).toBe(true)
      expect(wrapper.find('[data-tid="suite-item-observability"]').exists()).toBe(false)
      await wrapper.find('[data-tid="suite-item-fleet"]').trigger('click')
      expect(openSpy).toHaveBeenCalledWith('https://fleet.muon3d.com', '_blank', 'noopener')
      await wrapper.find('[data-tid="suite-selector"]').trigger('click')
      await wrapper.find('[data-tid="suite-item-admin"]').trigger('click')
      expect(push).toHaveBeenCalledWith('/admin')
      openSpy.mockRestore()
    })

    it('a moderator sees Admin only', async () => {
      cloudState.account = { staff_role: 'moderator' } as never
      const { wrapper } = selector()
      await wrapper.find('[data-tid="suite-selector"]').trigger('click')
      expect(wrapper.find('[data-tid="suite-item-admin"]').exists()).toBe(true)
      expect(wrapper.find('[data-tid="suite-item-fleet"]').exists()).toBe(false)
    })

    it('anyone else sees no staff group', async () => {
      cloudState.account = { staff_role: null } as never
      const { wrapper } = selector()
      await wrapper.find('[data-tid="suite-selector"]').trigger('click')
      expect(wrapper.find('[data-tid="suite-staff-group"]').exists()).toBe(false)
    })
  })
})

import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import SuiteSelector from '../SuiteSelector.vue'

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
    // Frame 2.1b: the external marker is the text glyph ↗, not an icon.
    const external = library.find('.suite-menu__external')
    expect(external.exists()).toBe(true)
    expect(external.text()).toBe('↗')
    expect(library.find('[data-icon="external"]').exists()).toBe(false)
    for (const id of ['control', 'app']) {
      expect(wrapper.find(`[data-tid="suite-item-${id}"] .suite-menu__external`).exists()).toBe(false)
    }

    await library.trigger('click')
    expect(openSpy).toHaveBeenCalledWith('https://library.muon3d.com', '_blank', 'noopener')
    expect(push).not.toHaveBeenCalled()
    openSpy.mockRestore()
  })

  it('Slicer is an external link to slicer.muon3d.com in a new tab', async () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    const { wrapper, push } = selector()

    await wrapper.find('[data-tid="suite-selector"]').trigger('click')
    const slicer = wrapper.find('[data-tid="suite-item-slicer"]')
    expect(slicer.exists()).toBe(true)
    expect(slicer.attributes('aria-label')).toBe('Slicer, opens in a new tab')
    // Frame 2.1b: Slicer carries the same ↗ text glyph as Library.
    const external = slicer.find('.suite-menu__external')
    expect(external.exists()).toBe(true)
    expect(external.text()).toBe('↗')
    expect(slicer.find('[data-icon="external"]').exists()).toBe(false)
    for (const id of ['control', 'app']) {
      expect(wrapper.find(`[data-tid="suite-item-${id}"] .suite-menu__external`).exists()).toBe(false)
    }

    await slicer.trigger('click')
    expect(openSpy).toHaveBeenCalledWith('https://slicer.muon3d.com/', '_blank', 'noopener')
    expect(push).not.toHaveBeenCalled()
    openSpy.mockRestore()
  })

  it('Slicer opens the slicer this build points at (VUE_MUON_SLICER_URL)', async () => {
    vi.stubEnv('VUE_MUON_SLICER_URL', 'https://slicer.example.test/embed.html')
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    const { wrapper } = selector()

    await wrapper.find('[data-tid="suite-selector"]').trigger('click')
    await wrapper.find('[data-tid="suite-item-slicer"]').trigger('click')
    expect(openSpy).toHaveBeenCalledWith('https://slicer.example.test/', '_blank', 'noopener')
    openSpy.mockRestore()
    vi.unstubAllEnvs()
  })

  it.each([
    [{ name: 'Library (no printer)', path: '/library' }, 'control'],
    [{ name: 'Slice (no printer)', path: '/slice' }, 'slicer'],
    [{ name: 'Account (no printer)', path: '/account/library' }, 'control'],
    [{ name: 'Printers', path: '/' }, 'control']
  ])('marks the current product for %o as %s, never Library', async (route, currentId) => {
    const { wrapper } = selector(route)
    await wrapper.find('[data-tid="suite-selector"]').trigger('click')
    for (const id of ['control', 'slicer', 'library', 'app']) {
      const row = wrapper.find(`[data-tid="suite-item-${id}"]`)
      expect(row.attributes('aria-current')).toBe(id === currentId ? 'page' : undefined)
      expect(row.find('[data-icon="check"]').exists()).toBe(id === currentId)
    }
    // The current row carries the check instead of the ↗ (storyboard 2.1b):
    // Slicer shows the glyph everywhere except on the Slice page itself.
    expect(wrapper.find('[data-tid="suite-item-slicer"] .suite-menu__external').exists()).toBe(currentId !== 'slicer')
  })
})

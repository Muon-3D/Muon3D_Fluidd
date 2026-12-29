import { shallowMount, RouterLinkStub } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import LibraryLinkBar from '../LibraryLinkBar.vue'

const mount = (state: object) => shallowMount(LibraryLinkBar, {
  propsData: { state: { signIn: false, opening: false, confirm: false, error: '', ...state } },
  stubs: { RouterLink: RouterLinkStub, CloudAccountDialog: { template: '<div data-tid="dialog" />' } }
})

describe('Library model prompt', () => {
  it('offers a way back and stays until dismissed', async () => {
    const w = mount({ error: 'This model is no longer available.' })
    expect(w.text()).toContain('This model is no longer available.')
    expect(w.findComponent(RouterLinkStub).props('to')).toBe('/library')
    await w.find('button').trigger('click')
    expect(w.emitted('dismiss')).toHaveLength(1)
  })

  it('only opens the sign-in dialog on request', async () => {
    const w = mount({ signIn: true })
    expect(w.find('[data-tid="dialog"]').exists()).toBe(false)
    await w.find('[data-tid="library-link-sign-in"]').trigger('click')
    expect(w.find('[data-tid="dialog"]').exists()).toBe(true)
  })

  it.each(['accept', 'dismiss'])('offers a choice before opening over current work (%s)', async choice => {
    const w = mount({ confirm: true })
    expect(w.emitted('accept')).toBeUndefined()
    await w.find(`[data-tid="library-link-${choice}"]`).trigger('click')
    expect(w.emitted(choice)).toHaveLength(1)
  })
})

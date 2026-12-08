import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import OpennessSummary from '../OpennessSummary.vue'

const settle = () => new Promise(resolve => setTimeout(resolve))
const state = (entry: string, levelsPreset = 'standard') => ({ entry, levelsPreset }) as never
const list = (value: string) => ({ claimed: true, knobs: ['hotspot_toggle', 'hotspot_change', 'wifi_change', 'update_install', 'plate_clear', 'usb_print', 'dev_mode'].map(id => ({ id, value })), switches: [] })

const show = (entry: string, answer: () => unknown, managed = false) => {
  const get = vi.fn(async () => answer())
  const wrapper = mount(OpennessSummary as any, { propsData: { state: state(entry), managed }, mocks: { $httpClient: { get } } })
  return { wrapper, get }
}

describe('OpennessSummary', () => {
  it('reads the permission list and shows entry, preset and levels', async () => {
    const { wrapper, get } = show('protected', () => ({ status: 200, data: list('owner') }))
    await settle()
    expect(get).toHaveBeenCalledWith('/server/aux/permissions', expect.anything())
    expect(wrapper.find('[data-tid="pa-openness-headline"]').text()).toBe('Entry is protected, and only the owner may use its Security settings.')
    expect(wrapper.find('[data-tid="pa-openness-preset"]').text()).toContain('Locked-down')
    expect(wrapper.find('[data-tid="pa-openness-levels"]').text()).toBe('Standard.')
  })

  it('goes over /muon-link when managed', async () => {
    const { get } = show('open', () => ({ status: 200, data: list('anyone') }), true)
    await settle()
    expect(get).toHaveBeenCalledWith('/muon-link/permissions', expect.anything())
  })

  it('still says who can get in when the permission list is refused', async () => {
    const { wrapper } = show('open', () => ({ status: 403, data: {} }))
    await settle()
    expect(wrapper.find('[data-tid="pa-openness-headline"]').text()).toBe('Entry is open.')
    expect(wrapper.find('[data-tid="pa-openness-preset"]').exists()).toBe(false)
  })

  it('does not say protected before the list is read, or for a custom mix', async () => {
    let answer: () => unknown = () => ({ status: 200, data: { claimed: true, switches: [], knobs: ['hotspot_toggle', 'hotspot_change', 'wifi_change', 'update_install', 'plate_clear', 'usb_print', 'dev_mode'].map((id, i) => ({ id, value: i === 2 ? 'anyone' : 'owner_and_shared' })) } })
    const { wrapper } = show('protected', () => answer())
    expect(wrapper.find('[data-tid="pa-openness-headline"]').text()).toBe('Entry is protected.')
    await settle()
    expect(wrapper.find('[data-tid="pa-openness-headline"]').text()).toBe('Entry is protected; some settings are not.')
    answer = () => ({ status: 200, data: list('owner_and_shared') })
  })

  it("reads again when the parent's refresh key moves (a reconnect, or a change made elsewhere)", async () => {
    const { wrapper, get } = show('open', () => ({ status: 200, data: list('anyone') }))
    await settle()
    expect(get).toHaveBeenCalledTimes(1)
    await wrapper.setProps({ refreshKey: 'a|1' })
    await settle()
    expect(get).toHaveBeenCalledTimes(2)
  })
})

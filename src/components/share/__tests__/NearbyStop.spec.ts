import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import NearbyStop from '../NearbyStop.vue'

const flushPromises = () => new Promise(resolve => setTimeout(resolve, 0))
const svc = vi.hoisted(() => ({ nearbyStopOffered: vi.fn(), sendNearbyStop: vi.fn() }))
vi.mock('@/services/recovery/nearby-stop', () => svc)

const LAN = 'http://newt.local'
const render = (confirm?: boolean | null, apiUrl = LAN) => mount(NearbyStop, {
  propsData: { apiUrl },
  mocks: {
    $confirm: vi.fn().mockResolvedValue(confirm),
    $store: { state: { config: { uiSettings: { general: { confirmOnEstop: confirm !== undefined } } } } }
  }
})

beforeEach(() => {
  svc.nearbyStopOffered.mockResolvedValue(true)
  svc.sendNearbyStop.mockResolvedValue(true)
})
afterEach(() => { vi.resetAllMocks() })

describe('KAN-12442 the emergency stop on the no-access screen', () => {
  it('shows the stop only when the printer says it is on offer', async () => {
    const offered = render()
    await flushPromises()
    expect(offered.find('[data-tid="nearby-stop-button"]').exists()).toBe(true)
    expect(svc.nearbyStopOffered).toHaveBeenCalledWith(LAN)

    svc.nearbyStopOffered.mockResolvedValue(false)
    const notOffered = render()
    await flushPromises()
    expect(notOffered.find('[data-tid="nearby-stop"]').exists()).toBe(false)
  })

  it('is hidden while the answer is not in yet', async () => {
    svc.nearbyStopOffered.mockReturnValue(new Promise(() => { /* never answers */ }))
    const w = render()
    await flushPromises()
    expect(w.find('[data-tid="nearby-stop"]').exists()).toBe(false)
  })

  it('sends the stop on click and says it was sent', async () => {
    const w = render()
    await flushPromises()
    await w.get('[data-tid="nearby-stop-button"]').trigger('click')
    await flushPromises()
    expect(svc.sendNearbyStop).toHaveBeenCalledWith(LAN)
    expect(w.get('[data-tid="nearby-stop-status"]').text()).toContain('Stop sent')
  })

  it('disables the button while a stop is in flight, so a double tap sends one', async () => {
    let done: (v: boolean) => void = () => { /* set below */ }
    svc.sendNearbyStop.mockReturnValue(new Promise<boolean>(resolve => { done = resolve }))
    const w = render()
    await flushPromises()
    const button = w.get('[data-tid="nearby-stop-button"]')
    await button.trigger('click')
    expect(button.attributes('disabled')).toBeDefined()
    await button.trigger('click')
    done(true)
    await flushPromises()
    expect(svc.sendNearbyStop).toHaveBeenCalledTimes(1)
    expect(button.attributes('disabled')).toBeUndefined()
  })

  it('says when the printer did not take it', async () => {
    svc.sendNearbyStop.mockResolvedValue(false)
    const w = render()
    await flushPromises()
    await w.get('[data-tid="nearby-stop-button"]').trigger('click')
    await flushPromises()
    expect(w.get('[data-tid="nearby-stop-status"]').text()).toContain('did not take the stop')
  })

  it('asks first when the person has Stop confirmation on, and does nothing if they keep going', async () => {
    const w = render(false)
    await flushPromises()
    await w.get('[data-tid="nearby-stop-button"]').trigger('click')
    await flushPromises()
    expect(svc.sendNearbyStop).not.toHaveBeenCalled()

    const yes = render(true)
    await flushPromises()
    await yes.get('[data-tid="nearby-stop-button"]').trigger('click')
    await flushPromises()
    expect(svc.sendNearbyStop).toHaveBeenCalledTimes(1)
  })

  it('asks again for another printer and drops a late answer for the old one', async () => {
    let late: (v: boolean) => void = () => { /* set below */ }
    svc.nearbyStopOffered.mockImplementationOnce(() => new Promise<boolean>(resolve => { late = resolve }))
    svc.nearbyStopOffered.mockResolvedValueOnce(false)
    const w = render()
    await w.setProps({ apiUrl: 'http://other.local' })
    await flushPromises()
    late(true)
    await flushPromises()
    expect(w.find('[data-tid="nearby-stop"]').exists()).toBe(false)
  })
})

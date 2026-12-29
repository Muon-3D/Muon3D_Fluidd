import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SetupStop from '../SetupStop.vue'
import { dismissStop, stopState } from '@/services/control/emergency-stop'
import { createSetupClient } from '@/services/muon-setup/client'

/** The set-up's stop is the app's own stop, with the set-up's connection as one more way. */
const press = async (transportFetch: (path: string) => Promise<Response>) => {
  const fetch = vi.fn(transportFetch)
  const client = createSetupClient({ transport: { fetch }, printerId: 'ab'.repeat(32), overBluetooth: true })
  const wrapper = mount(SetupStop, { propsData: { client, name: 'Mallow' }, mocks: { $t: (k: string) => k }, stubs: { StopOctagon: true } })
  await wrapper.find('[data-tid="setup-estop"]').trigger('click')
  await vi.advanceTimersByTimeAsync(7000)
  return { fetch, wrapper, said: () => wrapper.find('[data-tid="setup-estop-said"]').text() }
}

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { dismissStop(); vi.useRealTimers() })

describe('the stop during set-up', () => {
  it('goes by the app\'s own stop, over the set-up\'s connection', async () => {
    const { fetch, said } = await press(async () => new Response('{"result":"ok"}'))
    expect(fetch).toHaveBeenCalledWith('/printer/emergency_stop', expect.objectContaining({ method: 'POST' }))
    expect(stopState.phase).toBe('stopped')
    expect(said()).toBe('app.muon.setup.stop.stopped')
  })

  it('does not say stopped for a 200 that is not the printer\'s ok', async () => {
    const { said } = await press(async () => new Response('<!doctype html>'))
    expect(said()).toBe('app.muon.setup.stop.not_confirmed')
    expect(stopState.phase).toBe('failed')
  })

  it('has nothing of the website\'s own address to send to, and the press says so', async () => {
    const client = createSetupClient({ origin: 'https://control.muon3d.com' })
    expect(client.stopTarget('Mallow')).toBeNull()
    const wrapper = mount(SetupStop, { propsData: { client }, mocks: { $t: (k: string) => k }, stubs: { StopOctagon: true } })
    await wrapper.find('[data-tid="setup-estop"]').trigger('click')
    await vi.advanceTimersByTimeAsync(0)
    expect(stopState.why).toBe('unsent')
  })
})

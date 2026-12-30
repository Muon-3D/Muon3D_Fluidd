import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SetupStop from '../SetupStop.vue'
import { dismissStop, stopState } from '@/services/control/emergency-stop'
import { createSetupClient } from '@/services/muon-setup/client'
import { setupStopForKey } from '@/services/muon-setup/stop-key'

/** The set-up's stop is the app's own stop, with the set-up's connection as one more way. */
const press = async (transportFetch: (path: string) => Promise<Response>) => {
  const fetch = vi.fn(transportFetch)
  const client = createSetupClient({ transport: { fetch }, printerId: 'ab'.repeat(32), overBluetooth: true })
  const wrapper = mount(SetupStop, { propsData: { button: true, client, name: 'Mallow' }, mocks: { $t: (k: string) => k }, stubs: { StopOctagon: true } })
  await wrapper.find('[data-tid="setup-estop"]').trigger('click')
  await vi.advanceTimersByTimeAsync(7000)
  const said = wrapper.find('[data-tid="setup-estop-said"]').text()
  wrapper.destroy()
  return { fetch, said: () => said }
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

  it('says not confirmed when an open Bluetooth session takes the stop but never answers', async () => {
    const { fetch, said } = await press(() => new Promise<Response>(() => {}))
    expect(fetch).toHaveBeenCalled()
    expect(said()).toBe('app.muon.setup.stop.not_confirmed')
    // Never called sent: nothing took it.
    expect(stopState.nothingSent).toBe(true)
  })

  it('never says sent for a connection that is closed', async () => {
    const { said } = await press(async () => { throw new TypeError('closed') })
    expect(stopState.nothingSent).toBe(true)
    expect(said()).toBe('app.muon.setup.stop.not_sent')
  })

  it('is what Ctrl+Shift+E presses, while it is on screen', async () => {
    const fetch = vi.fn(async () => new Response('{"result":"ok"}'))
    const client = createSetupClient({ transport: { fetch }, overBluetooth: true })
    const wrapper = mount(SetupStop, { propsData: { client }, mocks: { $t: (k: string) => k }, stubs: { StopOctagon: true } })
    expect(wrapper.find('button').exists()).toBe(false)
    setupStopForKey()!.stop()
    await vi.advanceTimersByTimeAsync(100)
    expect(fetch).toHaveBeenCalledWith('/printer/emergency_stop', expect.objectContaining({ method: 'POST' }))
    wrapper.destroy()
    expect(setupStopForKey()).toBeUndefined()
  })

  it('has nothing of the website\'s own address to send to, and the press says so', async () => {
    const client = createSetupClient({ origin: 'https://control.muon3d.com' })
    expect(client.stopTarget('Mallow')).toBeNull()
    const wrapper = mount(SetupStop, { propsData: { button: true, client }, mocks: { $t: (k: string) => k }, stubs: { StopOctagon: true } })
    await wrapper.find('[data-tid="setup-estop"]').trigger('click')
    await vi.advanceTimersByTimeAsync(0)
    expect(stopState.why).toBe('unsent')
  })
})

describe('a press with no way', () => {
  it('leaves another printer\'s running stop notice alone', async () => {
    Object.assign(stopState, { phase: 'sending', printerName: 'Oak' })
    const wrapper = mount(SetupStop, { propsData: { button: true, client: createSetupClient({ origin: 'https://control.muon3d.com' }), name: 'Mallow' }, mocks: { $t: (k: string) => k }, stubs: { StopOctagon: true } })
    await wrapper.find('[data-tid="setup-estop"]').trigger('click')
    expect([stopState.phase, stopState.printerName]).toEqual(['sending', 'Oak'])
    wrapper.destroy()
  })

  it('with no button drawn still gets its word, in place of another printer\'s notice', async () => {
    Object.assign(stopState, { phase: 'sending', printerName: 'Oak' })
    const wrapper = mount(SetupStop, { propsData: { client: null, name: 'Mallow' }, mocks: { $t: (k: string) => k } })
    await (wrapper.vm as any).stop()
    expect([stopState.phase, stopState.why, stopState.printerName]).toEqual(['failed', 'unsent', 'Mallow'])
    wrapper.destroy()
  })
})

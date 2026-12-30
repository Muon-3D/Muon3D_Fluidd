import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SetupStopKey from '../SetupStopKey.vue'
import { dismissStop, stopState } from '@/services/control/emergency-stop'
import { createSetupClient } from '@/services/muon-setup/client'
import { setupStopForKey } from '@/services/muon-setup/stop-key'

/** A set-up shows no stop. Ctrl+Shift+E is still the app's own stop, with the set-up's connection as one more way. */
const hold = (propsData: Record<string, unknown>) => mount(SetupStopKey, { propsData })

const press = async (transportFetch: (path: string) => Promise<Response>) => {
  const fetch = vi.fn(transportFetch)
  const client = createSetupClient({ transport: { fetch }, printerId: 'ab'.repeat(32), overBluetooth: true })
  const wrapper = hold({ client, name: 'Mallow' })
  setupStopForKey()!.stop()
  await vi.advanceTimersByTimeAsync(7000)
  wrapper.destroy()
  return fetch
}

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { dismissStop(); vi.useRealTimers() })

describe('the stop key during set-up', () => {
  it('draws nothing: no button and no words', () => {
    const wrapper = hold({ client: null, name: 'Mallow' })
    expect(wrapper.find('button').exists()).toBe(false)
    expect(wrapper.find('[data-tid="setup-estop"]').exists()).toBe(false)
    expect(wrapper.text()).toBe('')
    wrapper.destroy()
  })

  it('goes by the app\'s own stop, over the set-up\'s connection', async () => {
    const fetch = await press(async () => new Response('{"result":"ok"}'))
    expect(fetch).toHaveBeenCalledWith('/printer/emergency_stop', expect.objectContaining({ method: 'POST' }))
    expect(stopState.phase).toBe('stopped')
  })

  it('does not say stopped for a 200 that is not the printer\'s ok', async () => {
    await press(async () => new Response('<!doctype html>'))
    expect(stopState.phase).toBe('failed')
  })

  it('does not say stopped or sent when an open Bluetooth session takes the stop but never answers', async () => {
    const fetch = await press(() => new Promise<Response>(() => {}))
    expect(fetch).toHaveBeenCalled()
    expect(stopState.phase).not.toBe('stopped')
    // Never called sent: nothing took it.
    expect(stopState.nothingSent).toBe(true)
  })

  it('never says sent for a connection that is closed', async () => {
    await press(async () => { throw new TypeError('closed') })
    expect(stopState.nothingSent).toBe(true)
  })

  it('is what Ctrl+Shift+E presses only while it is there', () => {
    const wrapper = hold({ client: null })
    expect(setupStopForKey()).toBeDefined()
    wrapper.destroy()
    expect(setupStopForKey()).toBeUndefined()
  })

  it('has nothing of the website\'s own address to send to, and the press says so', async () => {
    const client = createSetupClient({ origin: 'https://control.muon3d.com' })
    expect(client.stopTarget('Mallow')).toBeNull()
    const wrapper = hold({ client })
    setupStopForKey()!.stop()
    await vi.advanceTimersByTimeAsync(0)
    expect(stopState.why).toBe('unsent')
    wrapper.destroy()
  })
})

describe('a press with no way', () => {
  it('leaves another printer\'s running stop notice alone', () => {
    Object.assign(stopState, { phase: 'sending', printerName: 'Oak' })
    const wrapper = hold({ client: createSetupClient({ origin: 'https://control.muon3d.com' }), name: 'Mallow' })
    setupStopForKey()!.stop()
    expect([stopState.phase, stopState.printerName]).toEqual(['sending', 'Oak'])
    wrapper.destroy()
  })
})

import { afterEach, describe, expect, it, vi } from 'vitest'
import { defaultState } from '../state'
import { mutations } from '../mutations'
import { getters } from '../getters'
import { actions, LAN_PRINTERS_TIMEOUT_MS } from '../actions'
import type { ConfigState, InstanceConfig } from '../types'
import type { ActionContext } from 'vuex'
import type { RootState } from '../../types'

const getInstances = getters.getInstances as (state: ConfigState) => InstanceConfig[]
const getTokenKeys = getters.getTokenKeys as (state: ConfigState) => Record<string, string>
const discoverLanInstances = actions.discoverLanInstances as (
  context: Pick<ActionContext<ConfigState, RootState>, 'commit'>
) => Promise<boolean>

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('LAN printer discovery', () => {
  it('has a mutation that replaces the ephemeral LAN snapshot', () => {
    const mutation = mutations.setLanInstances

    expect(typeof mutation).toBe('function')

    const state = defaultState()
    mutation(state, [{
      name: 'Boxwood',
      apiUrl: 'http://192.168.1.21',
      socketUrl: 'ws://192.168.1.21/websocket',
      active: false,
      discovered: true
    }])

    expect(state.lanInstances.map(instance => instance.name)).toEqual(['Boxwood'])
    expect(localStorage.length).toBe(0)
  })

  it('merges discovered printers without duplicating a previously used instance', () => {
    const state = defaultState()
    state.instances = [{
      name: 'My Boxwood',
      apiUrl: 'http://192.168.1.21',
      socketUrl: 'ws://192.168.1.21/websocket',
      active: true
    }]
    state.lanInstances = [
      {
        name: 'Boxwood from mDNS',
        apiUrl: 'http://192.168.1.21',
        socketUrl: 'ws://192.168.1.21/websocket',
        active: false,
        discovered: true
      },
      {
        name: 'Walnut',
        apiUrl: 'http://192.168.1.22',
        socketUrl: 'ws://192.168.1.22/websocket',
        active: false,
        discovered: true
      }
    ]

    const instances = getInstances(state)

    expect(instances.map(instance => [instance.name, instance.active])).toEqual([
      ['My Boxwood', true],
      ['Walnut', false]
    ])
  })

  it('loads and validates the same-origin discovery feed', async () => {
    const state = defaultState()
    vi.stubGlobal('fetch', vi.fn(async (input: string, init: RequestInit) => {
      expect(input).toBe('/muon/lan-printers.json')
      expect(init.cache).toBe('no-store')
      return {
        ok: true,
        text: async () => JSON.stringify({
          version: 1,
          printers: [
            {
              name: 'Boxwood',
              apiUrl: 'http://192.168.1.21',
              socketUrl: 'ws://192.168.1.21/websocket',
              authKey: 'muon-boxwood-367a.local'
            },
            {
              name: 'Hostile',
              apiUrl: 'javascript:alert(1)',
              socketUrl: 'ws://192.168.1.99/websocket'
            }
          ]
        })
      }
    }))
    const commit = (name: string, payload: unknown) => {
      const mutation = mutations[name]
      if (mutation) mutation(state, payload)
    }

    expect(typeof actions.discoverLanInstances).toBe('function')
    await discoverLanInstances({ commit } as never)

    expect(state.lanInstances).toEqual([{
      name: 'Boxwood',
      apiUrl: 'http://192.168.1.21',
      socketUrl: 'ws://192.168.1.21/websocket',
      authKey: 'muon-boxwood-367a.local',
      active: false,
      discovered: true
    }])
  })

  const read = async (body: unknown, ok = true) => {
    const state = defaultState()
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok, json: async () => body, text: async () => typeof body === 'string' ? body : JSON.stringify(body) })))
    const there = await discoverLanInstances({ commit: (name: string, payload: unknown) => mutations[name]?.(state, payload) } as never)
    return { there, instances: state.lanInstances }
  }
  const entry = (host: string, over: Record<string, unknown> = {}) =>
    ({ name: 'Alder', apiUrl: `http://${host}`, socketUrl: `ws://${host}/websocket`, authKey: 'muon-alder-1111.local', ...over })

  it('KAN-14152: takes from the list only addresses of a home network, and nothing but a place to ask', async () => {
    const { there, instances } = await read({
      version: 1,
      printers: [
        entry('192.168.1.21'), entry('10.0.0.7'),
        entry('203.0.113.9'), entry('8.8.8.8'), entry('127.0.0.1'), entry('169.254.1.1'), entry('printer.example'), entry('[fe80::1]'),
        entry('192.168.1.22:8080'), entry('192.168.1.23', { apiUrl: 'http://192.168.1.23/printer/gcode/script?script=G28' }),
        entry('192.168.1.24', { apiUrl: 'https://192.168.1.24', socketUrl: 'wss://192.168.1.24/websocket' }),
        entry('192.168.1.25', { endpoint_id: 'a'.repeat(64), endpointId: 'a'.repeat(64) })
      ]
    })
    expect(there).toBe(true)
    expect(instances.map(i => i.apiUrl)).toEqual(['http://192.168.1.21', 'http://10.0.0.7', 'http://192.168.1.25'])
    // Who it is, the printer says itself when it is asked.
    expect(instances.every(i => i.endpointId === undefined && i.discovered === true)).toBe(true)
  })

  it('KAN-14152: an address of a provider\'s shared range is no neighbour\'s', async () => {
    const { there, instances } = await read({ version: 1, printers: [entry('100.64.0.5'), entry('100.127.255.9'), entry('172.16.0.5'), entry('172.32.0.5'), entry('192.168.1.21')] })
    expect(there).toBe(true)
    expect(instances.map(i => i.apiUrl)).toEqual(['http://172.16.0.5', 'http://192.168.1.21'])
  })

  it('KAN-14152: a list of more than 256 KB is not taken', async () => {
    const { there, instances } = await read({ version: 1, printers: [entry('192.168.1.21')], more: 'x'.repeat(256 * 1024) })
    expect(there).toBe(false)
    expect(instances).toEqual([])
  })

  it('KAN-14152: the list is taken from the serving printer itself, not from where it may point', async () => {
    await read({ version: 1, printers: [] })
    expect(vi.mocked(fetch).mock.lastCall![1]).toMatchObject({ redirect: 'error' })
  })

  it('KAN-14152: takes at most 64 printers, and no endless name', async () => {
    const { instances } = await read({ version: 1, printers: Array.from({ length: 200 }, (_, i) => entry(`192.168.1.${i + 1}`, { name: 'x'.repeat(500) })) })
    expect(instances).toHaveLength(64)
    expect(instances[0].name).toHaveLength(64)
  })

  it.each([
    ['an empty list is one', { version: 1, printers: [] }, true, true],
    ['no file is none', {}, false, false],
    ['another version is none', { version: 2, printers: [] }, true, false],
    ['something else is none', '<html>', true, false]
  ])('KAN-14152: %s', async (_what, body, ok, there) => {
    expect((await read(body, ok)).there).toBe(there)
  })

  it('stops waiting for a discovery file that never answers, so start-up is not held on it (KAN-10103)', async () => {
    vi.useFakeTimers()
    try {
      // A fetch that only ends when it is aborted, as one to a stalled server does.
      vi.stubGlobal('fetch', vi.fn((_input: string, init: RequestInit) => new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')))
      })))
      const commit = vi.fn()
      let done = false
      const pending = discoverLanInstances({ commit } as never).then(() => { done = true })

      await vi.advanceTimersByTimeAsync(LAN_PRINTERS_TIMEOUT_MS - 1)
      expect(done).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      await pending
      expect(done).toBe(true)
      expect(commit).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps a manually configured session when its stable key has an address change', () => {
    const state = defaultState()
    state.discovered = false
    state.authKey = 'muon-boxwood-367a.local'
    state.apiUrl = 'http://192.168.1.21'
    const before = getTokenKeys(state)

    state.apiUrl = 'http://192.168.1.84'
    const after = getTokenKeys(state)

    expect(after).toEqual(before)
  })

  it('never reuses a discovered printer token after an mDNS endpoint change', () => {
    const state = defaultState()
    const init = mutations.setInitApiConfig

    init(state, {
      name: 'Boxwood',
      apiUrl: 'http://192.168.1.21',
      socketUrl: 'ws://192.168.1.21/websocket',
      authKey: 'muon-boxwood-367a.local',
      active: false,
      discovered: true
    })
    const before = getTokenKeys(state)

    init(state, {
      name: 'Spoofed Boxwood',
      apiUrl: 'http://192.168.1.84',
      socketUrl: 'ws://192.168.1.84/websocket',
      authKey: 'muon-boxwood-367a.local',
      active: false,
      discovered: true
    })

    expect(getTokenKeys(state)).not.toEqual(before)
  })

  it('keeps the previous snapshot when discovery is temporarily unavailable', async () => {
    const state = defaultState()
    state.lanInstances = [{
      name: 'Known',
      apiUrl: 'http://192.168.1.20',
      socketUrl: 'ws://192.168.1.20/websocket',
      active: false,
      discovered: true
    }]
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
    const commit = (name: string, payload: unknown) => {
      const mutation = mutations[name]
      if (mutation) mutation(state, payload)
    }

    expect(typeof actions.discoverLanInstances).toBe('function')
    await discoverLanInstances({ commit } as never)

    expect(state.lanInstances.map(instance => instance.name)).toEqual(['Known'])
  })
})

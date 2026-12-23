/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-11383: a saved entry follows its printer to a secure name only once the printer proved its id there.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import store from '@/store'
import type { InstanceConfig } from '@/store/config/types'

const verdict = vi.hoisted(() => ({ value: 'match' as 'match' | 'unknown' | 'mismatch' }))
vi.mock('../identity-check', async orig => ({ ...(await orig<object>()), verifyLocalIdentity: vi.fn(async () => ({ verdict: verdict.value })) }))

const { discoveryState } = await import('../discovery')
const { followSavedToSecure } = await import('../saved-address')
const identity = await import('../identity-check')

const ID = 'a1a1a1a1'.repeat(8)
const NAME = 'abcdefghijklmnopqrst.muonlan.net'
const row = (secureName: string | null = NAME) => ({ printerId: ID, name: 'Maple', model: 'M1', linked: false, localAddrs: ['192.168.1.20'], secureName })
const saved = (): InstanceConfig => ({ name: 'Maple · E5CA', apiUrl: 'http://192.168.2.3', socketUrl: 'ws://192.168.2.3/websocket', active: false, endpointId: ID })
let n = 0
// A name is letters only; each test names its own, as a name is asked no more than once a minute.
const fresh = () => `${String.fromCharCode(97 + n++)}`.repeat(20) + '.muonlan.net'

beforeEach(() => {
  localStorage.clear()
  vi.mocked(identity.verifyLocalIdentity).mockClear()
  store.state.config.instances = [saved()]
  discoveryState.lanAccess = 'granted'
  // Each test names a fresh printer, as a minute has passed since the last asked.
  discoveryState.cloud = [row(fresh())]
})

describe('a saved printer follows its printer to the secure name it proved', () => {
  it('the printer said its id over that name: the entry moves there', async () => {
    verdict.value = 'match'
    await expect(followSavedToSecure()).resolves.toBe(1)
    const now = store.state.config.instances[0]
    expect(now.apiUrl).toMatch(/^https:\/\/.+\.muonlan\.net$/)
    expect(now.endpointId).toBe(ID)
    expect(now.socketUrl).toMatch(/^wss:\/\//)
  })

  it('another printer answered, or nothing did: the entry is not touched', async () => {
    for (const v of ['mismatch', 'unknown'] as const) {
      verdict.value = v
      discoveryState.cloud = [row(fresh())]
      await expect(followSavedToSecure()).resolves.toBe(0)
      expect(store.state.config.instances[0].apiUrl).toBe('http://192.168.2.3')
    }
  })

  it('the list alone proves nothing: with no secure name it asks nobody', async () => {
    discoveryState.cloud = [row(null)]
    await expect(followSavedToSecure()).resolves.toBe(0)
    expect(identity.verifyLocalIdentity).not.toHaveBeenCalled()
  })

  it('without the browser having allowed the local network, it asks nothing (no new prompt)', async () => {
    discoveryState.lanAccess = 'prompt'
    await expect(followSavedToSecure()).resolves.toBe(0)
    expect(identity.verifyLocalIdentity).not.toHaveBeenCalled()
  })

  it('asks the same name only once a minute', async () => {
    verdict.value = 'unknown'
    discoveryState.cloud = [row(fresh())]
    await followSavedToSecure()
    await followSavedToSecure()
    expect(identity.verifyLocalIdentity).toHaveBeenCalledTimes(1)
  })
})

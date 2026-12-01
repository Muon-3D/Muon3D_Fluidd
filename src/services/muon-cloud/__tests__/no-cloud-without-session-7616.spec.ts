import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { borrowCloudPrinter, cloudState, signOut } from '../state'
import { NO_CLOUD_ROUTE } from '../endpoint-hooks'
import { storeToken } from '../api'
import { resetCloudOutage } from '../outage'
import { stopUsingBluetoothFor } from '@/services/muon-ble/link'
import { EID } from '@/services/muon-ble/__tests__/fakes'

// KAN-7616 (Jack, 30 Nov): signed out, with an Open printer that is not linked, Control tried the Muon3D route after
// Bluetooth dropped. With no session and no link that route cannot work, so it is never tried: no console call, no relay dial.
const dials = vi.fn()
vi.mock('../iroh', async () => {
  const real = await vi.importActual<typeof import('../iroh')>('../iroh')
  return {
    ...real,
    browserEndpoint: vi.fn(async () => ({ endpointId: () => 'me', secretKey: () => new Uint8Array(32), close: async () => {} }) as any),
    managedEndpointFactory: () => Promise.resolve({
      async openRelay () { dials(); throw new Error('relay dialled') },
      close () {}
    })
  }
})

const printer = () => ({ id: EID, name: 'Newt', model: 'M1', version: '1', linked_at: 1, last_seen: Date.now() / 1000, online: true, online_since: null }) as any

describe('no Muon3D attempt without a session and a link (KAN-7616)', () => {
  let calls: string[]
  beforeEach(() => {
    resetCloudOutage()
    const saved = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => saved.set(key, value),
      removeItem: (key: string) => saved.delete(key)
    })
    localStorage.setItem('muon.cloud.url', 'https://console.example.test')
    calls = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? 'GET'} ${new URL(url).pathname}`)
      return new Response('{}', { status: 404 })
    }))
    dials.mockClear()
    cloudState.account = null
    cloudState.printers = []
    cloudState.ready = true
    cloudState.printersAsOf = 0
    cloudState.config = null
    cloudState.endpointId = null
  })
  afterEach(() => {
    stopUsingBluetoothFor(EID)
    storeToken(null)
    vi.unstubAllGlobals()
  })

  it('signed out, with no Bluetooth choice: refuses in words and calls nothing', async () => {
    storeToken(null)
    await expect(borrowCloudPrinter(EID).then(t => t.fetch('/server/info'))).rejects.toThrow(NO_CLOUD_ROUTE)
    expect(calls).toEqual([])
    expect(dials).not.toHaveBeenCalled()
  })

  it('signed in, but the printer is not on the account: no grant is asked for and no relay is dialled', async () => {
    storeToken('mock-session')
    cloudState.account = { id: 'sample', name: 'Sample', email: 'sample@example.test', created_at: 0 }
    cloudState.printers = []
    cloudState.printersAsOf = Date.now()
    await expect(borrowCloudPrinter(EID).then(t => t.fetch('/server/info'))).rejects.toThrow(NO_CLOUD_ROUTE)
    expect(calls).toEqual([])
    expect(dials).not.toHaveBeenCalled()
  })

  it('signed in with the printer on the account, the console is still asked', async () => {
    storeToken('mock-session')
    cloudState.account = { id: 'sample', name: 'Sample', email: 'sample@example.test', created_at: 0 }
    cloudState.printers = [printer()]
    await borrowCloudPrinter(EID).then(t => t.fetch('/server/info')).catch(() => {})
    expect(calls.length).toBeGreaterThan(0)
  })

  it('signed in with a token but the printer list never loaded: the dial is not refused', async () => {
    // initCloud sets ready even when /me or the list failed: an empty list is not "not on the account".
    storeToken('mock-session')
    cloudState.account = { id: 'sample', name: 'Sample', email: 'sample@example.test', created_at: 0 }
    cloudState.printers = []
    cloudState.ready = true
    cloudState.printersAsOf = 0
    await borrowCloudPrinter(EID).then(t => t.fetch('/server/info')).catch(() => {})
    expect(calls.length).toBeGreaterThan(0)
    await expect(borrowCloudPrinter(EID).then(t => t.fetch('/server/info'))).rejects.not.toThrow(NO_CLOUD_ROUTE)
  })

  it('after sign-out the old account list does not count as loaded for the next account', async () => {
    storeToken('mock-session')
    cloudState.account = { id: 'sample', name: 'Sample', email: 'sample@example.test', created_at: 0 }
    cloudState.printersAsOf = Date.now()
    await signOut()
    expect(cloudState.printersAsOf).toBe(0)
    storeToken('mock-session-b')
    cloudState.account = { id: 'other', name: 'Other', email: 'other@example.test', created_at: 0 }
    await borrowCloudPrinter(EID).then(t => t.fetch('/server/info')).catch(() => {})
    expect(calls.length).toBeGreaterThan(0)
  })
})

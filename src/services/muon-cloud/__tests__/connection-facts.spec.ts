import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildConnectionFacts } from '../connection-facts'
import type { DirectoryEntry } from '../directory'
import { autoRetry, routeMode } from '../route-choice'
import { relaySessionUp } from '../endpoint-hooks'
import { cloudState } from '../state'
import { bluetoothCarrying, bluetoothDropped, bluetoothDroppedAt, bluetoothLinkUp, bluetoothOpening } from '@/services/muon-ble/link'
import { lookNearby, nearbyState, type NearbyPrinter } from '@/services/muon-ble/nearby'
import { fakeBluetooth, removeBluetooth } from '@/services/muon-ble/__tests__/fakes'
import { routeIcons } from '@/services/printers-page/route-icons'

vi.mock('../route-choice', async importOriginal => ({
  ...await importOriginal<typeof import('../route-choice')>(),
  routeMode: vi.fn(() => 'auto')
}))
vi.mock('@/services/muon-ble/link', async importOriginal => ({
  ...await importOriginal<typeof import('@/services/muon-ble/link')>(),
  bluetoothCarrying: vi.fn(() => false),
  bluetoothLinkUp: vi.fn(() => false),
  bluetoothOpening: vi.fn(() => false),
  bluetoothDropped: vi.fn(() => null),
  bluetoothDroppedAt: vi.fn(() => 0),
  bluetoothDeviceFor: vi.fn(() => null)
}))

const entry = (overrides: Partial<DirectoryEntry> = {}): DirectoryEntry => ({
  key: 'm1',
  section: 'local',
  name: 'Workshop M1',
  endpointId: 'm1',
  active: null,
  health: 'available',
  detail: '',
  host: null,
  linkedTo: 'none',
  saved: [],
  ...overrides
})

const cloud = {
  id: 'm1',
  name: 'Workshop M1',
  model: 'M1',
  version: '',
  linked_at: 0,
  last_seen: 0,
  online: true,
  online_since: null,
  shared: true
}
const nearby: NearbyPrinter = {
  deviceId: 'device',
  device: { id: 'device', name: 'm1' } as NearbyPrinter['device'],
  endpointId: 'm1',
  localName: 'm1',
  display: 'M1',
  advert: null,
  heardAt: 1000
}
const sources = { signedIn: true, cloudReachable: true, bluetoothSupported: true, now: 1000 }

describe('buildConnectionFacts', () => {
  beforeEach(() => {
    vi.mocked(bluetoothCarrying).mockReturnValue(false)
    vi.mocked(bluetoothDropped).mockReturnValue(null)
    vi.mocked(bluetoothDroppedAt).mockReturnValue(sources.now)
    vi.mocked(bluetoothLinkUp).mockReturnValue(false)
    vi.mocked(bluetoothOpening).mockReturnValue(false)
    vi.mocked(routeMode).mockReturnValue('auto')
  })

  afterEach(() => {
    delete cloudState.status[cloud.id]
  })

  it('only gives the reconnect countdown to the matching printer in Auto', () => {
    autoRetry.current = { id: 'm1', route: 'lan', secondsLeft: 5, fallback: ['cloud'] }
    try {
      expect(buildConnectionFacts(entry(), sources).drop).toMatchObject({ route: 'lan', secondsLeft: 5 })
      expect(buildConnectionFacts(entry({ endpointId: 'm2' }), sources).drop).toBeNull()
      vi.mocked(routeMode).mockReturnValue('cloud')
      expect(buildConnectionFacts(entry(), sources).drop).toBeNull()
    } finally {
      autoRetry.current = null
    }
  })

  it('facts from a local entry', () => {
    vi.mocked(routeMode).mockReturnValue('auto')
    expect(buildConnectionFacts(entry({ active: 'local' }), {
      ...sources, preferredMode: 'cloud', attempt: 'lan', retry: { route: 'lan', until: 3001 }
    })).toMatchObject({
      active: 'local',
      onThisNetwork: true,
      linkedMine: false,
      shared: false,
      relayReachable: false,
      attempt: 'lan',
      drop: { route: 'lan', secondsLeft: 3 },
      sessionMode: 'auto',
      defaultMode: 'cloud'
    })
  })

  it('facts from a cloud entry', () => {
    cloudState.status[cloud.id] = { reachable: true, via: 'relay', updatedAt: sources.now }
    expect(buildConnectionFacts(entry({ active: 'cloud', section: 'cloud', cloud }), sources)).toMatchObject({
      active: 'cloud', signedIn: true, shared: true, relayReachable: true, relaySessionUp: true, onThisNetwork: false
    })
    expect(buildConnectionFacts(entry({ cloud: { ...cloud, shared: false }, linkedTo: 'mine' }), sources).linkedMine).toBe(true)
  })

  it('keeps a live relay available during a Bluetooth-carried session with stale presence', () => {
    cloudState.status[cloud.id] = { reachable: true, via: 'relay', updatedAt: sources.now }
    vi.mocked(bluetoothCarrying).mockReturnValue(true)
    const facts = buildConnectionFacts(entry({
      active: 'cloud', section: 'cloud', cloud: { ...cloud, online: false }
    }), sources)

    expect(relaySessionUp(cloud.id)).toBe(true)
    expect(facts.relayReachable).toBe(true)
    expect(routeIcons(facts)).toEqual({
      icons: [
        { key: 'lan', state: 'unavailable' },
        { key: 'cloud', state: 'available' },
        { key: 'ble', state: 'in-use' }
      ],
      offline: false
    })
  })

  it('marks cloud unavailable when only Bluetooth is reachable on a shared printer', () => {
    cloudState.status[cloud.id] = { reachable: true, via: 'bluetooth', updatedAt: sources.now }
    vi.mocked(bluetoothCarrying).mockReturnValue(true)
    const facts = buildConnectionFacts(entry({ active: 'cloud', cloud: { ...cloud, online: false } }), sources)

    expect(relaySessionUp(cloud.id)).toBe(false)
    expect(routeIcons(facts).icons).toEqual([
      { key: 'lan', state: 'unavailable' },
      { key: 'cloud', state: 'unavailable' },
      { key: 'ble', state: 'in-use' }
    ])
  })

  it.each(['bluetooth', 'relay'] as const)('lists the cloud as available after a Bluetooth drop with a %s status from the time of the drop', via => {
    cloudState.status[cloud.id] = { reachable: true, via, updatedAt: sources.now }
    vi.mocked(bluetoothDropped).mockReturnValue('Link dropped')
    const facts = buildConnectionFacts(entry({ active: 'cloud', cloud }), sources)

    expect(relaySessionUp(cloud.id)).toBe(via === 'relay')
    expect(routeIcons(facts)).toEqual({
      icons: [{ key: 'cloud', state: 'available' }],
      offline: false
    })
  })

  it('shows only LAN when a LAN read succeeds and the relay is down', () => {
    const facts = buildConnectionFacts(entry({ active: 'local', linkedTo: 'mine' }), {
      ...sources, status: { reachable: true, updatedAt: sources.now }
    })

    expect(facts.relayReachable).toBe(false)
    expect(routeIcons(facts).icons).toEqual([{ key: 'lan', state: 'in-use' }])
  })

  it('keeps Bluetooth search idle while the browser chooser is open', async () => {
    fakeBluetooth()
    const choosing = lookNearby()
    try {
      expect(nearbyState.choosing).toBe(true)
      expect(buildConnectionFacts(entry(), sources).bleScan).toEqual({ state: 'idle' })
    } finally {
      await choosing
      removeBluetooth()
    }
  })

  it('facts from a Bluetooth-carried session', () => {
    vi.mocked(bluetoothCarrying).mockReturnValue(true)
    vi.mocked(bluetoothLinkUp).mockReturnValue(true)
    vi.mocked(routeMode).mockReturnValue('ble')
    expect(buildConnectionFacts(entry({ nearby }), sources)).toMatchObject({
      bluetoothSupported: true,
      bluetoothPaired: true,
      bluetoothHeard: true,
      bluetoothCarrying: true,
      bluetoothLinkUp: true,
      bluetoothParked: false,
      sessionMode: 'ble'
    })
  })

  it('facts when signed out', () => {
    expect(buildConnectionFacts(entry({ section: 'cloud', cloud, linkedTo: 'mine' }), {
      ...sources, signedIn: false
    })).toMatchObject({ signedIn: false, linkedMine: false, shared: false, relayReachable: false, relaySessionUp: false })
  })

  it('reads Bluetooth opening and dropped state without treating them as carrying', () => {
    vi.mocked(bluetoothOpening).mockReturnValue(true)
    vi.mocked(bluetoothDropped).mockReturnValue('Link dropped')
    expect(buildConnectionFacts(entry({ nearby }), sources)).toMatchObject({
      attempt: 'ble', drop: { route: 'ble', secondsLeft: null }, bluetoothHeard: true, bluetoothCarrying: false
    })
  })

  it('checks known local routes and ignores unconfirmed address hints', () => {
    const localRouteInput = { hosted: true, pageHost: 'control.example', host: null, secureName: null, nearby: undefined, nearbyChecked: true, blockedByPage: false }
    expect(buildConnectionFacts(entry(), { ...sources, localRouteInput: { ...localRouteInput, secureName: 'm1.example' } }).onThisNetwork).toBe(true)
    expect(buildConnectionFacts(entry(), { ...sources, localRouteInput: { ...localRouteInput, printerSaid: 'm1.local' } }).onThisNetwork).toBe(false)
  })
})

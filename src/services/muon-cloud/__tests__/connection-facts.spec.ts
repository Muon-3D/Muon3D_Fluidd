import { beforeEach, describe, expect, it, vi } from 'vitest'
import { buildConnectionFacts } from '../connection-facts'
import type { DirectoryEntry } from '../directory'
import { routeMode } from '../route-choice'
import { relaySessionUp } from '../endpoint-hooks'
import { bluetoothCarrying, bluetoothDropped, bluetoothLinkUp, bluetoothOpening } from '@/services/muon-ble/link'
import { nearbyState, type NearbyPrinter } from '@/services/muon-ble/nearby'
import { routeIcons } from '@/services/printers-page/route-icons'

vi.mock('../endpoint-hooks', async importOriginal => ({
  ...await importOriginal<typeof import('../endpoint-hooks')>(),
  relaySessionUp: vi.fn(() => false)
}))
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
    vi.mocked(relaySessionUp).mockReturnValue(false)
    vi.mocked(bluetoothCarrying).mockReturnValue(false)
    vi.mocked(bluetoothDropped).mockReturnValue(null)
    vi.mocked(bluetoothLinkUp).mockReturnValue(false)
    vi.mocked(bluetoothOpening).mockReturnValue(false)
    vi.mocked(routeMode).mockReturnValue('auto')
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
    vi.mocked(relaySessionUp).mockReturnValue(true)
    expect(buildConnectionFacts(entry({ active: 'cloud', section: 'cloud', cloud }), sources)).toMatchObject({
      active: 'cloud', signedIn: true, shared: true, relayReachable: true, relaySessionUp: true, onThisNetwork: false
    })
    expect(buildConnectionFacts(entry({ cloud: { ...cloud, shared: false }, linkedTo: 'mine' }), sources).linkedMine).toBe(true)
  })

  it('keeps a live relay available during a Bluetooth-carried session with stale presence', () => {
    vi.mocked(relaySessionUp).mockReturnValue(true)
    vi.mocked(bluetoothCarrying).mockReturnValue(true)
    const facts = buildConnectionFacts(entry({
      active: 'cloud', section: 'cloud', cloud: { ...cloud, online: false }
    }), sources)

    expect(facts.relayReachable).toBe(true)
    expect(routeIcons(facts)).toEqual({
      icons: [{ key: 'cloud', state: 'available' }, { key: 'ble', state: 'in-use' }],
      label: 'Bluetooth',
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

  it.each([[false, 'idle'], [true, 'scan']] as const)('reads the chooser state when choosing=%s', (choosing, state) => {
    const previous = nearbyState.choosing
    nearbyState.choosing = choosing
    try {
      expect(buildConnectionFacts(entry({ nearby }), sources)).toMatchObject({ bleScan: { state }, nearbyRssi: null })
    } finally {
      nearbyState.choosing = previous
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

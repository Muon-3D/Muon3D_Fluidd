import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildConnectionFacts } from '../connection-facts'
import type { DirectoryEntry } from '../directory'
import { routeMode } from '../route-choice'
import { relaySessionUp } from '../endpoint-hooks'
import { cloudState } from '../state'
import { bluetoothCarrying, bluetoothDropped, bluetoothDroppedAt, bluetoothLinkUp, bluetoothOpening } from '@/services/muon-ble/link'
import { lookNearby, nearbyState, startNearby, stopNearby, type NearbyPrinter } from '@/services/muon-ble/nearby'
import { advert, EID, fakeBluetooth, fakePrinter, OTHER_EID, removeBluetooth } from '@/services/muon-ble/__tests__/fakes'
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
      icons: [{ key: 'cloud', state: 'available' }, { key: 'ble', state: 'in-use' }],
      label: 'Bluetooth',
      offline: false
    })
  })

  it('does not list the cloud when Bluetooth is carrying and is the only reachable status', () => {
    cloudState.status[cloud.id] = { reachable: true, via: 'bluetooth', updatedAt: sources.now }
    vi.mocked(bluetoothCarrying).mockReturnValue(true)
    const facts = buildConnectionFacts(entry({ active: 'cloud', cloud: { ...cloud, online: false } }), sources)

    expect(relaySessionUp(cloud.id)).toBe(false)
    expect(routeIcons(facts).icons).toEqual([{ key: 'ble', state: 'in-use' }])
  })

  it.each(['bluetooth', 'relay'] as const)('lists the cloud as available after a Bluetooth drop with a %s status from the time of the drop', via => {
    cloudState.status[cloud.id] = { reachable: true, via, updatedAt: sources.now }
    vi.mocked(bluetoothDropped).mockReturnValue('Link dropped')
    const facts = buildConnectionFacts(entry({ active: 'cloud', cloud }), sources)

    expect(relaySessionUp(cloud.id)).toBe(via === 'relay')
    expect(routeIcons(facts)).toEqual({
      icons: [{ key: 'cloud', state: 'available' }],
      label: null,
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

  it('shows Searching for all unheard printers during an untargeted chooser', () => {
    const { choosing, choosingScope, printers } = nearbyState
    nearbyState.choosing = true
    nearbyState.choosingScope = { kind: 'all' }
    nearbyState.printers = [nearby]
    try {
      expect(buildConnectionFacts(entry(), sources)).toMatchObject({
        bluetoothHeard: true, bleScan: { state: 'idle' }, nearbyRssi: null
      })
      expect(buildConnectionFacts(entry({ endpointId: 'other' }), sources)).toMatchObject({
        bluetoothHeard: false, bleScan: { state: 'scan' }, nearbyRssi: null
      })
      expect(buildConnectionFacts(entry({ endpointId: EID }), sources).bleScan.state).toBe('scan')
    } finally {
      nearbyState.choosing = choosing
      nearbyState.choosingScope = choosingScope
      nearbyState.printers = printers
    }
  })

  it('shows Searching only for the unheard printer matching the chooser target prefix', async () => {
    fakeBluetooth()
    const endpointId = EID.slice(0, 16) + OTHER_EID.slice(16)
    const choosing = lookNearby({ endpointId: EID.toUpperCase() })
    try {
      expect(nearbyState.choosingScope).toEqual({ kind: 'endpoint', prefix: EID.slice(0, 16) })
      expect(buildConnectionFacts(entry({ endpointId: ` ${endpointId.toUpperCase()} ` }), sources).bleScan.state).toBe('scan')
      expect(buildConnectionFacts(entry({ endpointId: OTHER_EID }), sources).bleScan.state).toBe('idle')
      expect(buildConnectionFacts(entry({ endpointId, nearby: { ...nearby, endpointId } }), sources)).toMatchObject({
        bluetoothHeard: true, bleScan: { state: 'idle' }
      })
    } finally {
      await choosing
      removeBluetooth()
    }
    expect(nearbyState.choosingScope).toBeNull()
    expect(buildConnectionFacts(entry({ endpointId }), sources).bleScan.state).toBe('idle')
  })

  it('shows Searching only for unheard printers with the exact device name in a name-only chooser', async () => {
    fakeBluetooth()
    const localName = 'walnut-8987'
    const named = entry({ endpointId: EID, nearby: { ...nearby, endpointId: EID, localName, deviceName: localName, heardAt: 0 } })
    const other = entry({
      endpointId: OTHER_EID,
      nearby: { ...nearby, endpointId: OTHER_EID, localName: localName.toUpperCase(), deviceName: localName.toUpperCase(), heardAt: 0 }
    })
    const unknown = entry({ endpointId: null, name: localName })
    const choosing = lookNearby({ name: localName })
    try {
      expect(buildConnectionFacts(named, sources).bleScan.state).toBe('scan')
      expect(buildConnectionFacts(other, sources).bleScan.state).toBe('idle')
      expect(buildConnectionFacts(unknown, sources).bleScan.state).toBe('idle')
    } finally {
      await choosing
      removeBluetooth()
    }
  })

  it.each([
    ['Device Name', 'scan'],
    ['walnut-8987', 'idle']
  ])('reports the name-only chooser for %s as %s when device and advert names differ', async (name, state) => {
    const printer = fakePrinter({ name: 'Device Name', watch: true })
    const { printers } = nearbyState
    localStorage.clear()
    nearbyState.printers = []
    const { bt } = fakeBluetooth({ chosen: printer.device })
    try {
      await startNearby()
      const sighting = (await lookNearby())!
      printer.advertise(advert(0), 'walnut-8987')
      expect(sighting.localName).toBe('walnut-8987')
      sighting.heardAt = 0
      bt.requestDevice.mockRejectedValueOnce(new DOMException('User cancelled', 'NotFoundError'))
      const choosing = lookNearby({ name })
      const scan = buildConnectionFacts(entry({ endpointId: EID, nearby: sighting }), sources).bleScan.state
      await choosing
      expect(scan).toBe(state)
    } finally {
      stopNearby()
      removeBluetooth()
      nearbyState.printers = printers
      localStorage.clear()
    }
  })

  it('keeps a printer with only an advertised name idle in a name-only chooser', async () => {
    fakeBluetooth()
    const choosing = lookNearby({ name: 'walnut-8987' })
    const scan = buildConnectionFacts(entry({
      nearby: { ...nearby, device: fakePrinter({ name: null }).device, localName: 'walnut-8987', heardAt: 0 }
    }), sources).bleScan.state
    await choosing
    removeBluetooth()
    expect(scan).toBe('idle')
  })

  it.each([
    [null, EID, 'scan'],
    [OTHER_EID, EID, 'scan'],
    [EID, OTHER_EID, 'idle']
  ])('uses the advert prefix for a printer with directory id %s and advertised id %s', async (endpointId, advertisedId, state) => {
    fakeBluetooth()
    const choosing = lookNearby({ endpointId: EID })
    const scan = buildConnectionFacts(entry({
      endpointId,
      nearby: {
        ...nearby,
        endpointId,
        heardAt: 0,
        advert: { endpointPrefix: advertisedId.slice(0, 16).toUpperCase(), busy: false, unclaimed: false }
      }
    }), sources).bleScan.state
    await choosing
    removeBluetooth()
    expect(scan).toBe(state)
  })

  it('matches a name chooser using the device name recorded by the last chooser when there is no sighting', async () => {
    fakeBluetooth()
    const storageKey = 'muon.ble.printers'
    const previous = localStorage.getItem(storageKey)
    const localName = 'walnut-8987'
    localStorage.setItem(storageKey, JSON.stringify({ device: { endpointId: 'm1', localName } }))
    const choosing = lookNearby({ name: localName })
    try {
      expect(buildConnectionFacts(entry(), sources).bleScan.state).toBe('scan')
    } finally {
      await choosing
      removeBluetooth()
      if (previous === null) localStorage.removeItem(storageKey)
      else localStorage.setItem(storageKey, previous)
    }
  })

  it('shows Searching for all unheard printers when the chooser id is unusable and has no name', async () => {
    fakeBluetooth()
    const choosing = lookNearby({ endpointId: 'not-an-endpoint-id' })
    try {
      expect(buildConnectionFacts(entry({ endpointId: EID }), sources).bleScan.state).toBe('scan')
      expect(buildConnectionFacts(entry({ endpointId: OTHER_EID }), sources).bleScan.state).toBe('scan')
      expect(buildConnectionFacts(entry({ endpointId: null }), sources).bleScan.state).toBe('scan')
    } finally {
      await choosing
      removeBluetooth()
    }
  })

  it('reports a fresh Bluetooth advertisement matching the printer prefix as found before pairing', () => {
    const { printers } = nearbyState
    const endpointPrefix = '0123456789abcdef'
    nearbyState.printers = [{
      ...nearby, endpointId: null, advert: { endpointPrefix, busy: false, unclaimed: false }
    }]
    try {
      expect(buildConnectionFacts(entry({ endpointId: endpointPrefix + endpointPrefix }), sources)).toMatchObject({
        bluetoothPaired: false, bluetoothHeard: true, bleScan: { state: 'found', localName: nearby.localName }, nearbyRssi: null
      })
    } finally {
      nearbyState.printers = printers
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

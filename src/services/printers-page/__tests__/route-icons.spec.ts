import { describe, expect, it } from 'vitest'
import type { ConnectionFacts } from '@/services/muon-cloud/connection-facts'
import { routeIcons } from '../route-icons'

const facts = (overrides: Partial<ConnectionFacts> = {}): ConnectionFacts => ({
  active: null,
  signedIn: false,
  linkedMine: false,
  shared: false,
  onThisNetwork: false,
  relayReachable: false,
  relaySessionUp: false,
  bluetoothSupported: true,
  bluetoothPaired: false,
  bluetoothHeard: false,
  bleScan: { state: 'idle' },
  nearbyRssi: null,
  bluetoothCarrying: false,
  bluetoothParked: false,
  bluetoothLinkUp: false,
  attempt: null,
  drop: null,
  sessionMode: 'auto',
  defaultMode: 'auto',
  ...overrides
})

const relay = { signedIn: true, linkedMine: true, relayReachable: true }
const nearby = { bluetoothPaired: true, bluetoothHeard: true }

describe('routeIcons', () => {
  it('lists Active LAN and Standby cloud in order', () => {
    expect(routeIcons(facts({ ...relay, active: 'local', onThisNetwork: true }))).toEqual({
      icons: [{ key: 'lan', state: 'in-use' }, { key: 'cloud', state: 'available' }],
      label: 'Wi-Fi · this network',
      offline: false
    })
  })

  it('lists Available routes with no label if none is in use', () => {
    expect(routeIcons(facts({ ...relay, ...nearby, onThisNetwork: true }))).toEqual({
      icons: ['lan', 'cloud', 'ble'].map(key => ({ key, state: 'available' })),
      label: null,
      offline: false
    })
  })

  it('lists a Held Bluetooth route', () => {
    expect(routeIcons(facts({ ...nearby, sessionMode: 'ble' })).icons).toEqual([{ key: 'ble', state: 'available' }])
  })

  it.each(['lan', 'cloud', 'ble'] as const)('lists %s while Connecting', route => {
    expect(routeIcons(facts({ signedIn: true, linkedMine: true, attempt: route })).icons)
      .toEqual([{ key: route, state: 'available' }])
  })

  it('lists Reconnecting LAN while cloud is Next and Bluetooth is Then', () => {
    expect(routeIcons(facts({ ...relay, ...nearby, attempt: 'lan', drop: { route: 'lan', secondsLeft: 2 } })).icons)
      .toEqual([{ key: 'lan', state: 'available' }])
  })

  it('omits cloud and Bluetooth while Waiting for the LAN attempt', () => {
    expect(routeIcons(facts({ ...relay, ...nearby, attempt: 'lan' })).icons)
      .toEqual([{ key: 'lan', state: 'available' }])
  })

  it('omits Bluetooth while Searching… takes precedence over Connecting', () => {
    expect(routeIcons(facts({ ...nearby, attempt: 'ble', bleScan: { state: 'scan' } })))
      .toEqual({ icons: [], label: null, offline: true })
  })

  it.each(['found', 'pairing', 'wrong'] as const)('omits Bluetooth while Found (%s) takes precedence over Held', state => {
    expect(routeIcons(facts({
      ...nearby, bluetoothLinkUp: true, sessionMode: 'ble', bleScan: { state }
    }))).toEqual({ icons: [], label: null, offline: true })
  })

  it.each(['timeout', 'error'] as const)('omits Bluetooth after a search ends with %s', state => {
    expect(routeIcons(facts({ ...nearby, bleScan: { state } })))
      .toEqual({ icons: [], label: null, offline: true })
  })

  it('lists an available Bluetooth route when RSSI is unknown', () => {
    expect(routeIcons(facts({ ...nearby, nearbyRssi: null })).icons).toEqual([{ key: 'ble', state: 'available' }])
  })

  it.each([
    ['Not here, Signed out and Not nearby', {}],
    ['Not linked', { signedIn: true, relayReachable: true }],
    ['Unavailable', { signedIn: true, linkedMine: true, active: 'cloud' }],
    ['Not available', { ...nearby, bluetoothSupported: false }]
  ] satisfies Array<[string, Partial<ConnectionFacts>]>)('omits routes with chips %s', (_, overrides) => {
    expect(routeIcons(facts(overrides))).toEqual({ icons: [], label: null, offline: true })
  })

  it('R-142 a Bluetooth session is never shown as cloud', () => {
    expect(routeIcons(facts({ ...relay, active: 'cloud', relaySessionUp: true, bluetoothCarrying: true }))).toEqual({
      icons: [{ key: 'cloud', state: 'available' }, { key: 'ble', state: 'in-use' }],
      label: 'Bluetooth',
      offline: false
    })
  })

  it('uses Bluetooth before LAN when the parked link is open', () => {
    const model = routeIcons(facts({ active: 'local', onThisNetwork: true, bluetoothParked: true, bluetoothLinkUp: true }))
    expect(model.label).toBe('Bluetooth')
    expect(model.icons).toEqual([{ key: 'lan', state: 'available' }, { key: 'ble', state: 'in-use' }])
  })

  it('keeps a closed parked link available while heard', () => {
    expect(routeIcons(facts({ ...nearby, bluetoothParked: true })).icons).toEqual([{ key: 'ble', state: 'available' }])
  })

  it.each([
    [false, 'Cloud'],
    [true, 'Shared with you']
  ])('labels an active relay with shared=%s', (shared, label) => {
    expect(routeIcons(facts({ ...relay, linkedMine: !shared, shared, relaySessionUp: true }))).toEqual({
      icons: [{ key: 'cloud', state: 'in-use' }], label, offline: false
    })
  })
})

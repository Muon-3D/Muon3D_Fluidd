/**
 * KAN-2487: the menus follow the live route, anyone can pick a route they can reach,
 * and a known printer is on the network before it is opened.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PrinterEntriesMixin, { liveRouteOf } from '../printer-entries'
import { carryOverBluetooth, undoCarry } from './bleCarrying'
import { EID, fakePrinter } from '@/services/muon-ble/__tests__/fakes'
import * as link from '@/services/muon-ble/link'
import * as nearby from '@/services/muon-ble/nearby'
import { chooseRouteMode, routeMode } from '@/services/muon-cloud/route-choice'
import { chooseRelay, relayChosen } from '@/services/secure-origin/hosted'
import { discoveryState } from '@/services/muon-cloud/discovery'
import { printerDirectory, type CardAction, type DirectoryEntry } from '@/services/muon-cloud/directory'

type Fn = (this: unknown, ...a: any[]) => any
const methods = (PrinterEntriesMixin as unknown as { options: { methods: Record<string, Fn> } }).options.methods

const entry = (over: Partial<DirectoryEntry> = {}): DirectoryEntry => ({
  key: `cloud:${EID}`,
  section: 'cloud',
  name: 'Boxwood',
  endpointId: EID,
  health: 'online',
  detail: '',
  host: null,
  active: null,
  linkedTo: 'mine',
  saved: [],
  cloud: { id: EID, online: true } as DirectoryEntry['cloud'],
  ...over
})
const ids = (a: CardAction[]) => a.map(x => x.id).filter(id => id.startsWith('connect-'))

beforeEach(() => {
  nearby.nearbyState.support = 'supported'
  discoveryState.cloud = []
  discoveryState.cloudChecked = true
})
afterEach(() => { undoCarry(); vi.restoreAllMocks() })

describe('menus follow the live route', () => {
  it('Auto releases an explicit relay choice before opening the card', async () => {
    chooseRouteMode(EID, 'cloud')
    chooseRelay(EID)
    const printer = entry({ active: 'cloud' })
    const openEntry = vi.fn(() => {
      expect(routeMode(EID)).toBe('auto')
      expect(relayChosen(EID)).toBe(false)
    })
    await methods.onAction.call({ openEntry }, printer, 'connect-auto')
    expect(openEntry).toHaveBeenCalledWith(printer)
  })

  it('on Bluetooth: Connect locally and Muon3D, not Bluetooth', async () => {
    chooseRouteMode(EID, 'ble')
    await carryOverBluetooth(EID)
    const e = entry({ active: 'cloud', host: '192.168.1.20' })
    expect(liveRouteOf(e)).toBe('ble')
    expect(ids(methods.cloudActions(e))).toEqual(['connect-local', 'connect-cloud'])
  })

  it('on Muon3D: Connect locally and Bluetooth', () => {
    chooseRouteMode(EID, 'cloud')
    expect(ids(methods.cloudActions(entry({ active: 'cloud' })))).toEqual(['connect-local', 'connect-bluetooth'])
  })

  it('on the local network: Connected locally stays listed, greyed, then Muon3D and Bluetooth (I-881)', () => {
    chooseRouteMode(EID, 'lan')
    const all = methods.cloudActions(entry({ active: 'local' })) as CardAction[]
    expect(ids(all)).toEqual(['connect-local', 'connect-cloud', 'connect-bluetooth'])
    expect(all[0]).toMatchObject({ label: 'Connected locally', disabled: true })
  })

  it('not open: all three, with the unavailable one greyed and a reason', () => {
    const all = methods.cloudActions(entry()) as CardAction[]
    expect(ids(all)).toEqual(['connect-local', 'connect-cloud', 'connect-bluetooth'])
    const local = all.find(a => a.id === 'connect-local')!
    expect(local.disabled).toBe(true)
    expect(local.hint).toBeTruthy()
  })

  it('Connect locally is open while connected over Bluetooth, when the printer answers on the network', async () => {
    await carryOverBluetooth(EID)
    const all = methods.cloudActions(entry({ active: 'cloud', host: '192.168.1.20' })) as CardAction[]
    expect(all.find(a => a.id === 'connect-local')).toMatchObject({ disabled: false })
  })
})

describe('routes for a printer you do not own', () => {
  const saved = entry({ key: 'local:http://x', section: 'local', cloud: undefined, linkedTo: 'other', host: '192.168.1.20' })

  it('a saved printer off the account offers Local and Bluetooth, and no Muon3D route (KAN-3586)', () => {
    const all = methods.localActions.call({ askAction: methods.askAction }, saved) as CardAction[]
    expect(ids(all)).toEqual(['connect-local', 'connect-bluetooth'])
    expect(all.find(a => a.id === 'connect-bluetooth')?.disabled).toBe(false)
  })

  it('"Ask for access" is shown for a protected printer linked to another account (KAN-3993)', () => {
    const all = methods.localActions.call({ askAction: methods.askAction }, saved) as CardAction[]
    expect(all.map(a => a.id)).toContain('ask')
  })

  it('an Open printer linked to another account has no "Ask for access": anyone can go in (KAN-3993, D-166)', () => {
    const open = { ...saved, lan: { entry: 'open' } as DirectoryEntry['lan'] }
    const all = methods.localActions.call({ askAction: methods.askAction }, open) as CardAction[]
    expect(all.map(a => a.id)).not.toContain('ask')
    expect(ids(all)).toEqual(['connect-local', 'connect-bluetooth'])
  })

  it('a printer found nearby that nobody owns offers Bluetooth', () => {
    const found = entry({ section: 'found', cloud: undefined, linkedTo: 'none', nearby: { device: {} } as DirectoryEntry['nearby'] })
    const all = methods.foundActions.call({ askAction: methods.askAction }, found) as CardAction[]
    expect(ids(all)).toContain('connect-bluetooth')
  })

  it.each([null, 'guest@example.test', 'another@example.test'])('offers both nearby routes and keeps discovered printers reachable for %s', email => {
    const now = Date.now()
    const host = '192.168.1.20'
    const boxwood = { host, apiUrl: `http://${host}`, endpointId: 'boxwood-id', name: 'Boxwood', link: { phase: 'linked' as const, account: 'owner@example.test' }, health: { state: 'ready' as const, checkedAt: now } }
    const sloe = { printerId: 'sloe-id', name: 'Sloe', model: 'M1', linked: true, localAddrs: ['192.168.1.21'] }
    const directory = printerDirectory({
      account: [],
      status: {},
      email,
      saved: [],
      found: [boxwood],
      nearby: [{ deviceId: 'radio', device: {} as NonNullable<DirectoryEntry['nearby']>['device'], endpointId: sloe.printerId, display: 'Sloe', localName: 'sloe', advert: null, heardAt: now }],
      cloudNearby: [sloe],
      activeCloudId: null,
      local: null,
      searching: false,
      now
    })
    expect(directory.cloud).toEqual([])
    expect(directory.found.map(e => [e.name, e.health, e.linkedTo])).toEqual([
      ['Boxwood', 'online', 'other'],
      // KAN-14831: the advert proves Bluetooth proximity, not a Wi-Fi response. Both routes remain offered.
      ['Sloe', 'nearby', 'other']
    ])
    for (const found of directory.found) {
      const actions = methods.foundActions.call({ askAction: methods.askAction }, found) as CardAction[]
      expect(actions.filter(a => a.id.startsWith('connect-'))).toMatchObject([
        { id: 'connect-local', disabled: false },
        { id: 'connect-bluetooth', disabled: false }
      ])
    }
  })

  it('does not offer a local route when a printer has only been heard over Bluetooth', () => {
    const found = entry({ section: 'found', cloud: undefined, linkedTo: 'other', nearby: { device: {} } as DirectoryEntry['nearby'] })
    const actions = methods.foundActions.call({ askAction: methods.askAction }, found) as CardAction[]
    expect(ids(actions)).toEqual(['connect-bluetooth'])
  })

  it.each(['picked', 'cancelled', 'wrong device'])('handles a %s chooser for a Bluetooth sighting with no full ID', async outcome => {
    const sighting = { deviceId: 'boxwood', device: {} as nearby.NearbyPrinter['device'], advert: { endpointPrefix: 'p1' } } as nearby.NearbyPrinter
    vi.spyOn(nearby, 'lookNearby').mockImplementation(async () => {
      if (outcome === 'cancelled') return null
      sighting.endpointId = outcome === 'wrong device' ? 'p2' : 'p1'
      return sighting
    })
    const found = entry({ section: 'found', cloud: undefined, endpointId: null, linkedTo: 'other', nearby: sighting })
    const vm = { connectCloud: vi.fn(), connectOverBluetooth: methods.connectOverBluetooth, notice: null }
    await methods.onAction.call(vm, found, 'connect-bluetooth')
    if (outcome === 'picked') {
      expect(vm.connectCloud).toHaveBeenCalledWith(expect.objectContaining({ endpointId: 'p1' }), sighting.device, false)
    } else {
      expect(vm.connectCloud).not.toHaveBeenCalled()
      if (outcome === 'wrong device') expect(vm.notice).toContain("That device isn't Boxwood")
    }
  })

  it('does not retry Bluetooth for a printer without an endpoint ID', async () => {
    const connectOverBluetooth = vi.fn()
    await methods.onAction.call({ connectOverBluetooth }, entry({ cloud: undefined, endpointId: null }), 'retry-bluetooth')
    expect(connectOverBluetooth).not.toHaveBeenCalled()
  })

  it.each(['auto', 'lan'] as const)('connecting once over Bluetooth preserves the %s preference', async mode => {
    chooseRouteMode(EID, mode)
    const run = vi.fn()
    await methods.connectCloud.call({ run }, saved, { id: 'dev' }, false, false)
    expect(routeMode(EID)).toBe(mode)
    expect(run).toHaveBeenCalledWith(saved.key, expect.any(Function), true, 'ble', EID)
  })

  it('choosing Bluetooth for it holds Bluetooth, with no account', async () => {
    const connect = vi.fn()
    const device = { id: 'dev' }
    const c = { connectCloud: methods.connectCloud, run: connect }
    await methods.connectCloud.call(c, saved, device)
    expect(routeMode(EID)).toBe('ble')
    expect(connect).toHaveBeenCalled()
  })
})

describe('a known printer is on the network before it is opened (KAN-2487)', () => {
  const sources = (over: Record<string, unknown> = {}) => ({
    account: [],
    status: {},
    email: null,
    saved: [{ name: 'Sloe', apiUrl: 'http://sloe.local:7125', socketUrl: 'ws://sloe.local:7125/websocket', endpointId: 'sloe-id' }],
    found: [],
    cloudNearby: [],
    nearby: [],
    activeCloudId: null,
    ...over
  }) as unknown as Parameters<typeof printerDirectory>[0]

  it('a saved printer the service finds beside this browser is on this network, not "Not found"', () => {
    // KAN-14831: an address is a candidate until its identity answers.
    const row = { printerId: 'sloe-id', name: 'Sloe', model: 'M1', linked: true, localAddrs: ['192.168.1.30'] }
    expect(printerDirectory(sources({ cloudNearby: [row] })).local[0]).toMatchObject({ health: 'unconfirmed', detail: 'Not checked yet' })
    const [e] = printerDirectory(sources({ cloudNearby: [{ ...row, identityAt: Date.now(), identityCheck: 'answered' }] })).local
    expect(e.health).toBe('available')
    expect(e.detail).toBe('On this network')
  })

  it('without that, it is still Not found on this network (control)', () => {
    const [e] = printerDirectory(sources()).local
    expect(e.detail).toBe('Not found on this network')
  })
})

describe('a held Bluetooth route follows what carries the session (KAN-7832)', () => {
  const e = () => entry({ active: 'cloud' })

  it('held with nothing carrying: ble', () => {
    expect(liveRouteOf(e())).toBe('cloud')
    link.useBluetoothFor(EID, fakePrinter().device)
    expect(liveRouteOf(e())).toBe('ble')
    link.stopUsingBluetoothFor(EID)
    expect(liveRouteOf(e())).toBe('cloud')
  })

  it('held and carrying: ble', async () => {
    await carryOverBluetooth(EID)
    expect(liveRouteOf(e())).toBe('ble')
  })

  it('held but the relay is carrying: cloud, and Bluetooth is offered again as a retry', () => {
    link.useBluetoothFor(EID, fakePrinter().device)
    link.noteBluetoothFellBack(EID, 'The printer answered over the cloud, not over Bluetooth.')
    expect(liveRouteOf(e())).toBe('cloud')
    expect(ids(methods.cloudActions(entry({ active: 'cloud' })))).toContain('connect-bluetooth')
    link.stopUsingBluetoothFor(EID)
  })
})

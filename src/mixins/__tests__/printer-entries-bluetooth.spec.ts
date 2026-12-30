import { afterEach, describe, expect, it, vi } from 'vitest'
import PrinterEntriesMixin from '../printer-entries'
import * as cloudStateModule from '@/services/muon-cloud/state'
import { activateCloudPrinter, activateLocalPrinter } from '@/services/muon-cloud/activate'
import { chooseRouteMode, routeMode } from '@/services/muon-cloud/route-choice'
import { EID, fakeEndpoint, fakePrinter } from '@/services/muon-ble/__tests__/fakes'
import { bluetoothCarrying, bluetoothRouteFor, stopUsingBluetoothFor, useBluetoothFor, wantsBluetoothFor } from '@/services/muon-ble/link'
import type { CardAction, DirectoryEntry } from '@/services/muon-cloud/directory'

vi.mock('@/services/muon-cloud/activate', async importOriginal => ({
  ...await importOriginal<typeof import('@/services/muon-cloud/activate')>(),
  activateCloudPrinter: vi.fn(async () => {}),
  activateLocalPrinter: vi.fn(async () => false)
}))
const activate = vi.mocked(activateCloudPrinter)
const activateLocal = vi.mocked(activateLocalPrinter)

// cloudActions reads nothing from the component, so it runs without mounting one.
const cloudActions = (PrinterEntriesMixin as unknown as {
  options: { methods: { cloudActions: (e: DirectoryEntry) => CardAction[] } }
}).options.methods.cloudActions

it('opens the card normally when no setup page is known', async () => {
  const { MANAGED_API_URL } = await import('@/services/muon-cloud/origin')
  const { noteFoundNew } = await import('@/services/muon-setup/waiting')
  const openCloudEntry = vi.fn()
  const card = entry(true, false)
  const saved = [{ apiUrl: MANAGED_API_URL, endpointId: EID }]
  noteFoundNew(MANAGED_API_URL, '', EID)
  const { openEntry } = (PrinterEntriesMixin as any).options.methods
  openEntry.call({ openCloudEntry }, { ...card, saved })
  expect(openCloudEntry).toHaveBeenCalledOnce()
})

const entry = (online: boolean, heard: boolean): DirectoryEntry => ({
  key: 'cloud:walnut',
  section: 'cloud',
  name: 'Walnut',
  endpointId: 'walnut',
  health: online ? 'online' : 'offline',
  detail: '',
  host: null,
  active: null,
  linkedTo: 'mine',
  saved: [],
  cloud: { id: 'walnut', online } as DirectoryEntry['cloud'],
  nearby: heard ? ({ device: {} } as DirectoryEntry['nearby']) : undefined
})

const offersBluetooth = (e: DirectoryEntry) => cloudActions(e).some(a => a.id === 'connect-bluetooth' && !a.disabled)

describe('Connect over Bluetooth (KAN-1175)', () => {
  it('is offered for a printer heard nearby while the service calls it online', () => {
    expect(offersBluetooth(entry(true, true))).toBe(true)
  })

  it('is offered for a printer heard nearby that the service has lost', () => {
    expect(offersBluetooth(entry(false, true))).toBe(true)
  })

  it('is not offered for a printer nobody heard', () => {
    expect(offersBluetooth(entry(true, false))).toBe(false)
  })
})

describe('choosing the way in (KAN-1253)', () => {
  const connectCloud = (PrinterEntriesMixin as unknown as {
    options: { methods: { connectCloud: (this: unknown, e: DirectoryEntry, route?: unknown) => unknown } }
  }).options.methods.connectCloud
  const device = { addEventListener () {}, removeEventListener () {} } as any
  const drop = vi.spyOn(cloudStateModule, 'dropCloudConnection').mockImplementation(() => {})

  afterEach(() => {
    stopUsingBluetoothFor('walnut')
    drop.mockClear()
    activate.mockClear()
    activateLocal.mockClear()
  })

  const component = (busy: boolean) => ({
    run: async (_key: string, work: () => Promise<boolean>) => { if (!busy) await work() }
  })

  it('keeps hearing BLE heartbeat ticks after connecting over the cloud (KAN-10442)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const printer = fakePrinter()
      const { endpoint, links } = fakeEndpoint(EID)
      useBluetoothFor(EID, printer.device)
      await bluetoothRouteFor(endpoint, EID)
      await vi.advanceTimersByTimeAsync(100)
      printer.notify(new Uint8Array([7]))
      await vi.advanceTimersByTimeAsync(1500)
      expect(bluetoothCarrying(EID)).toBe(true)
      await connectCloud.call(component(false), { ...entry(true, true), endpointId: EID, cloud: { id: EID, online: true } as DirectoryEntry['cloud'] }, 'relay')
      expect(activate).toHaveBeenCalledWith(EID)
      expect(wantsBluetoothFor(EID)).toBe(false)
      const pings = () => printer.written.filter(bytes => bytes[0] === 0x70 && bytes[4] === 2)
      for (let tick = 1; tick <= 4; tick++) {
        await vi.advanceTimersByTimeAsync(5000)
        expect(pings()).toHaveLength(tick)
        const pong = pings()[tick - 1].slice()
        pong[4] = 3
        printer.notify(pong)
        expect(links[0].received.at(-1)).toEqual(pong)
      }
      expect(bluetoothCarrying(EID)).toBe(false)
      printer.drop()
      await vi.advanceTimersByTimeAsync(10000)
      expect(pings()).toHaveLength(4)
    } finally {
      stopUsingBluetoothFor(EID)
      vi.useRealTimers()
    }
  })

  it('connect-cloud undoes an earlier Bluetooth choice and drops the open connection', async () => {
    useBluetoothFor('walnut', device)
    expect(wantsBluetoothFor('walnut')).toBe(true)
    await connectCloud.call(component(false), entry(true, true), 'relay')
    expect(wantsBluetoothFor('walnut')).toBe(false)
    expect(drop).toHaveBeenCalledWith('walnut')
    expect(activate).toHaveBeenCalledWith('walnut')
  })

  it('an explicit cloud failure never tries Bluetooth', async () => {
    activate.mockRejectedValueOnce(new Error('cloud unavailable'))
    await expect(connectCloud.call(component(false), entry(true, true), 'relay')).rejects.toThrow('cloud unavailable')
    expect(activate).toHaveBeenCalledOnce()
    expect(wantsBluetoothFor('walnut')).toBe(false)
  })

  it('an explicit LAN failure never opens a managed route', async () => {
    const methods = (PrinterEntriesMixin as unknown as { options: { methods: Record<string, (...args: any[]) => any> } }).options.methods
    const c = { ...component(false), localInstance: () => ({ apiUrl: 'http://192.0.2.1' }) }
    await methods.connectLocal.call(c, entry(true, true))
    expect(activateLocal).toHaveBeenCalledOnce()
    expect(activate).not.toHaveBeenCalled()
  })

  it('Auto falls back from LAN to cloud, then Bluetooth if cloud also fails', async () => {
    chooseRouteMode('walnut', 'auto')
    const methods = (PrinterEntriesMixin as unknown as { options: { methods: Record<string, (...args: any[]) => any> } }).options.methods
    const c = { ...component(false), localInstance: () => ({ apiUrl: 'http://192.0.2.1' }) }
    activate.mockRejectedValueOnce(new Error('cloud unavailable'))
    await methods.connectLocal.call(c, entry(true, true), true)
    expect(activateLocal).toHaveBeenCalledOnce()
    expect(activate).toHaveBeenCalledTimes(2)
    expect(wantsBluetoothFor('walnut')).toBe(true)
  })

  it('Auto tries cloud first and may fall back to a known Bluetooth printer', async () => {
    chooseRouteMode('walnut', 'auto')
    activate.mockRejectedValueOnce(new Error('cloud unavailable'))
    await connectCloud.call(component(false), entry(true, true))
    expect(activate).toHaveBeenCalledTimes(2)
    expect(wantsBluetoothFor('walnut')).toBe(true)
  })

  it('connect-bluetooth stores the device and drops the open connection', async () => {
    await connectCloud.call(component(false), entry(true, true), device)
    expect(wantsBluetoothFor('walnut')).toBe(true)
    expect(drop).toHaveBeenCalledWith('walnut')
  })

  it('a click ignored while another open is busy changes nothing', async () => {
    useBluetoothFor('walnut', device)
    await connectCloud.call(component(true), entry(true, true), 'relay')
    expect(wantsBluetoothFor('walnut')).toBe(true)
    await connectCloud.call(component(true), entry(true, true), device)
    expect(drop).not.toHaveBeenCalled()
    expect(activate).not.toHaveBeenCalled()
  })
})

describe('pairing with a printer that is set up and not on this account (signed out too)', () => {
  const methods = (PrinterEntriesMixin as unknown as { options: { methods: Record<string, (...args: any[]) => any> } }).options.methods
  const device = { addEventListener () {}, removeEventListener () {} } as any
  const heard = { deviceId: 'dev-1', device, localName: 'walnut-8987', display: 'Walnut', endpointId: 'cafe'.repeat(16), advert: null, heardAt: 1 }
  const component = () => ({
    notice: 'old' as string | null,
    run: async (_key: string, work: () => Promise<boolean>) => { await work() },
    pairNearbyPrinter: methods.pairNearbyPrinter
  })

  afterEach(() => {
    stopUsingBluetoothFor(heard.endpointId)
    activate.mockClear()
  })

  it('opens it over Bluetooth on the radio route, needing no account', async () => {
    const c = component()
    await methods.pairNearbyPrinter.call(c, heard)
    expect(wantsBluetoothFor(heard.endpointId)).toBe(true)
    expect(activate).toHaveBeenCalledWith(heard.endpointId)
    expect(c.notice).toBeNull()
  })

  it.each(['nearby-info', 'open-bluetooth'])('a found printer that is set up pairs from its tile instead of only saying what it is: %s (KAN-13413)', async action => {
    const pairNearbyPrinter = vi.fn()
    const e = { key: 'ble:dev-1', row: { action, name: 'Walnut', nearby: heard } } as unknown as DirectoryEntry
    await methods.openFoundEntry.call({ pairNearby: methods.pairNearby, pairNearbyPrinter }, e)
    expect(pairNearbyPrinter).toHaveBeenCalledWith(heard, 'ble:dev-1', false)
  })

  it('a click on the tile opens it with no held route; only the Pair over Bluetooth button holds Bluetooth', async () => {
    chooseRouteMode(heard.endpointId, 'auto')
    const c = { ...component(), pairNearby: methods.pairNearby }
    const e = { key: 'ble:dev-1', row: { action: 'nearby-info', name: 'Walnut', nearby: heard } } as unknown as DirectoryEntry
    await methods.openFoundEntry.call(c, e)
    expect(routeMode(heard.endpointId)).toBe('auto')
    expect(activate).toHaveBeenCalledWith(heard.endpointId)
    await methods.onAction.call({ ...c, openFoundEntry: methods.openFoundEntry }, e, 'pair-bluetooth')
    expect(routeMode(heard.endpointId)).toBe('ble')
    chooseRouteMode(heard.endpointId, 'auto')
  })

  it('does nothing for a sighting with no EndpointId', async () => {
    await methods.pairNearbyPrinter.call(component(), { ...heard, endpointId: null })
    expect(activate).not.toHaveBeenCalled()
  })
})

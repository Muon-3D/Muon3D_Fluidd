import Vue from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bluetoothCarrying, bluetoothLinkUp, bluetoothRouteFor, bluetoothHungUp, printerNotReady, cappedSegment, MAX_WRITE_SEGMENT, noteBluetoothDropped, openBleLink, releaseBluetoothLink, remoteRouteIcon, remoteRouteLabel, stopUsingBluetoothFor, takesBleLinks, useBluetoothFor, wantsBluetoothFor } from '../link'
import { cloudState } from '@/services/muon-cloud/state'
import { heardRecently, NEARBY_FRESH_MS } from '../heard'
import { nearbyState } from '../nearby'
import { EID, fakeEndpoint, fakePrinter, info, OTHER_EID } from './fakes'

afterEach(() => {
  stopUsingBluetoothFor(EID)
  Vue.delete(cloudState.status, EID)
  Vue.delete(cloudState.status, EID.toUpperCase())
})

describe('openBleLink', () => {
  it("joins the GATT connection to the endpoint: INFO's segment size, HELLO out on RX, the reply in on TX", async () => {
    const printer = fakePrinter({ infoValue: info(0, 244) })
    const { endpoint, links } = fakeEndpoint()
    const link = await openBleLink(endpoint, printer.device)
    expect(link.printerId).toBe(EID)
    expect(endpoint.addLink).toHaveBeenCalledWith('central', 244)
    expect(printer.calls).toContain('notify')
    expect(printer.written[0]).toEqual(new Uint8Array([1]))
    expect(links[0].received).toEqual([new Uint8Array([2])])
    expect(link.isOpen()).toBe(true)
    await link.disconnect()
  })

  it('caps the segment size at 244 even when INFO says 512 (BlueZ drops 512-byte writes)', async () => {
    const printer = fakePrinter({ infoValue: info(0, 512) })
    const { endpoint } = fakeEndpoint()
    const link = await openBleLink(endpoint, printer.device)
    expect(endpoint.addLink).toHaveBeenCalledWith('central', MAX_WRITE_SEGMENT)
    expect(MAX_WRITE_SEGMENT).toBe(244)
    await link.disconnect()
  })

  it('keeps a smaller INFO segment size, and leaves an unknown one to the endpoint', () => {
    expect(cappedSegment(182)).toBe(182)
    expect(cappedSegment(244)).toBe(244)
    expect(cappedSegment(245)).toBe(244)
    expect(cappedSegment(0)).toBeUndefined()
  })

  it('hangs up with BYE, then drops the GATT connection', async () => {
    const printer = fakePrinter()
    const { endpoint } = fakeEndpoint()
    const link = await openBleLink(endpoint, printer.device)
    await link.disconnect()
    await link.closed
    expect(printer.written[printer.written.length - 1]).toEqual(new Uint8Array([3]))
    expect(printer.calls[printer.calls.length - 1]).toBe('disconnect')
    expect(link.isOpen()).toBe(false)
  })

  it('closes the link when the radio drops', async () => {
    const printer = fakePrinter()
    const { endpoint, links } = fakeEndpoint()
    const link = await openBleLink(endpoint, printer.device)
    printer.drop()
    await link.closed
    expect(links[0].isClosed()).toBe(true)
  })

  it('refuses a printer whose HELLO names another printer than its INFO', async () => {
    const printer = fakePrinter()
    const { endpoint } = fakeEndpoint(OTHER_EID)
    await expect(openBleLink(endpoint, printer.device)).rejects.toThrow(/different printers/)
    expect(printer.calls[printer.calls.length - 1]).toBe('disconnect')
  })

  // KAN-12957: the printer serves one device at a time and turns a second one away after it has read INFO.
  it('says the connection dropped, and what may hold it, when the printer hangs up on this device twice', async () => {
    const printer = fakePrinter({ taken: true, name: 'muon-m1-maple-e5ca' })
    const { endpoint } = fakeEndpoint()
    const refused = await openBleLink(endpoint, printer.device, { takenRetryMs: 1 }).catch(e => e)
    expect(bluetoothHungUp(refused)).toBe(true)
    // A weak radio looks the same: not said as a fact.
    expect(refused.message).toBe('The Bluetooth connection to Maple dropped. Another device may be connected to it, and only one can be at a time. Check that, then try again.')
    expect(printer.calls.filter(c => c === 'connect')).toHaveLength(2)
  })

  it('says another device is connected only when the printer itself said so', async () => {
    const printer = fakePrinter({ taken: true, name: 'muon-m1-maple-e5ca' })
    nearbyState.printers.push({ deviceId: printer.device.id, device: printer.device, localName: '', display: '', endpointId: EID, advert: { unclaimed: false, busy: true, endpointPrefix: EID.slice(0, 16) }, advertAt: Date.now(), heardAt: 0 } as any)
    try {
      const { endpoint } = fakeEndpoint()
      const refused = await openBleLink(endpoint, printer.device, { takenRetryMs: 1 }).catch(e => e)
      expect(refused.message).toBe('Another device is connected to Maple over Bluetooth, and only one can be at a time. Disconnect it there, then try again.')
    } finally {
      nearbyState.printers.splice(0)
    }
  })

  it('connects on the second try when the place was still held by the link before, or the radio dropped once', async () => {
    const printer = fakePrinter({ taken: 1 })
    const { endpoint } = fakeEndpoint()
    const link = await openBleLink(endpoint, printer.device, { takenRetryMs: 1 })
    expect(link.printerId).toBe(EID)
    await link.disconnect()
  })

  it('gives up when HELLO gets no answer, and frees the device for another try', async () => {
    const printer = fakePrinter({ answers: false })
    const { endpoint } = fakeEndpoint()
    const error = await openBleLink(endpoint, printer.device, { helloTimeoutMs: 50 }).catch(e => e)
    expect(error.message).toMatch(/is near, but it isn't answering yet/)
    expect(error.detail).toMatch(/handshake timed out/)
    expect(printerNotReady(error)).toBe(true)
    expect(bluetoothHungUp(error)).toBe(false)
    expect(printer.calls[printer.calls.length - 1]).toBe('disconnect')
    // The failed attempt does not hold the device: a second one gets as far as HELLO again.
    await expect(openBleLink(endpoint, printer.device, { helloTimeoutMs: 50 })).rejects.toThrow(/isn't answering yet/)
  })

  it('connects again when the first connection goes down before its services are read (Boxwood, 5 Nov)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const printer = fakePrinter()
      const server = printer.device.gatt
      const connect = server.connect
      const getPrimaryService = server.getPrimaryService
      let stale = true
      // Chrome resolves connect() on the connection readInfo just hung up;
      // that connection then ends, and service discovery fails.
      server.getPrimaryService = async (uuid: string) => {
        if (stale) {
          stale = false
          server.disconnect()
          throw Object.assign(new Error('GATT Server is disconnected. Cannot retrieve services. (Re)connect first with `device.gatt.connect`.'), { name: 'NetworkError' })
        }
        return getPrimaryService(uuid)
      }
      server.connect = connect
      const { endpoint } = fakeEndpoint()
      const opening = openBleLink(endpoint, printer.device)
      await vi.advanceTimersByTimeAsync(1000)
      const link = await opening
      expect(link.printerId).toBe(EID)
      expect(link.isOpen()).toBe(true)
      expect(printer.calls.filter(c => c === 'connect')).toHaveLength(2)
      await link.disconnect()
    } finally {
      vi.useRealTimers()
    }
  })

  it('outlasts a Windows teardown: three lost setups, then the fourth connects (btmon, 5 Nov)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const printer = fakePrinter()
      const server = printer.device.gatt
      const getPrimaryService = server.getPrimaryService
      let lost = 3
      server.getPrimaryService = async (uuid: string) => {
        if (lost > 0) {
          lost--
          server.disconnect()
          throw Object.assign(new Error('GATT Server is disconnected. Cannot retrieve services.'), { name: 'NetworkError' })
        }
        return getPrimaryService(uuid)
      }
      const { endpoint } = fakeEndpoint()
      const opening = openBleLink(endpoint, printer.device)
      await vi.advanceTimersByTimeAsync(6000)
      const link = await opening
      expect(link.isOpen()).toBe(true)
      expect(printer.calls.filter(c => c === 'connect')).toHaveLength(4)
      await link.disconnect()
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not retry a GATT failure that is not a lost connection', async () => {
    const printer = fakePrinter()
    printer.device.gatt.getPrimaryService = async () => { throw new Error('no such service') }
    const { endpoint } = fakeEndpoint()
    await expect(openBleLink(endpoint, printer.device)).rejects.toThrow('no such service')
    expect(printer.calls.filter(c => c === 'connect')).toHaveLength(1)
  })

  it('refuses a second link to a device that has one', async () => {
    const printer = fakePrinter()
    const { endpoint } = fakeEndpoint()
    const link = await openBleLink(endpoint, printer.device)
    await expect(openBleLink(endpoint, printer.device)).rejects.toThrow(/already connected/)
    await link.disconnect()
  })
})

describe('the Bluetooth route', () => {
  it('opens a link only for a printer the person asked to open over Bluetooth', async () => {
    const printer = fakePrinter()
    const { endpoint } = fakeEndpoint()
    expect(await bluetoothRouteFor(endpoint, EID)).toBeNull()
    useBluetoothFor(EID, printer.device)
    const link = await bluetoothRouteFor(endpoint, EID)
    expect(link?.printerId).toBe(EID)
    // Reused while it is up.
    expect(await bluetoothRouteFor(endpoint, EID)).toBe(link)
    expect(endpoint.addLink).toHaveBeenCalledTimes(1)
  })

  it('releasing the link forgets it at once and hangs it up, and keeps the choice', async () => {
    const printer = fakePrinter()
    const { endpoint, links } = fakeEndpoint()
    useBluetoothFor(EID, printer.device)
    const first = await bluetoothRouteFor(endpoint, EID)

    const hangingUp = releaseBluetoothLink(EID)
    // The route no longer holds the closing link: the radio is still going down
    // here, so a route that kept it would hand it back as if it were up.
    await expect(bluetoothRouteFor(endpoint, EID)).rejects.toThrow(/already connected/)
    expect(links[0].isClosed()).toBe(true)
    expect(wantsBluetoothFor(EID)).toBe(true)

    await hangingUp
    expect(first?.isOpen()).toBe(false)
    const second = await bluetoothRouteFor(endpoint, EID)
    expect(second).not.toBe(first)
    expect(second?.isOpen()).toBe(true)
    expect(endpoint.addLink).toHaveBeenCalledTimes(2)
  })

  it('holds the printer as reachable while the link is up and after a deliberate hang-up, and stops when the radio drops (KAN-5974)', async () => {
    nearbyState.printers.splice(0)
    const printer = fakePrinter()
    const { endpoint } = fakeEndpoint()
    useBluetoothFor(EID, printer.device)
    await bluetoothRouteFor(endpoint, EID)
    const sighting = () => nearbyState.printers.find(p => p.deviceId === printer.device.id)!
    sighting().heardAt = Date.now() - 10 * 60_000
    expect(heardRecently(sighting())).toBe(true)

    // Leaving the printer hangs up on purpose: no longer connected, but nearby (reconnectable) for a while, then gone.
    await releaseBluetoothLink(EID)
    expect(bluetoothLinkUp(EID)).toBe(false)
    expect(sighting().held).toBe(false)
    expect(heardRecently(sighting())).toBe(true)
    expect(heardRecently(sighting(), Date.now() + NEARBY_FRESH_MS + 1)).toBe(false)

    // The radio dropping under a live link ends the claim.
    await bluetoothRouteFor(endpoint, EID)
    printer.drop()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(heardRecently(sighting())).toBe(false)
  })

  it('stops holding the printer once the person stops using Bluetooth for it (KAN-5974)', async () => {
    nearbyState.printers.splice(0)
    const printer = fakePrinter()
    const { endpoint } = fakeEndpoint()
    useBluetoothFor(EID, printer.device)
    await bluetoothRouteFor(endpoint, EID)
    const sighting = nearbyState.printers.find(p => p.deviceId === printer.device.id)!
    expect(sighting.held).toBe(true)
    stopUsingBluetoothFor(EID)
    expect(sighting.held).toBe(false)
    expect(heardRecently(sighting, Date.now() + NEARBY_FRESH_MS + 1)).toBe(false)
  })

  it('does nothing with an endpoint that takes no Bluetooth links (the console before muon-link#31)', async () => {
    const printer = fakePrinter()
    useBluetoothFor(EID, printer.device)
    expect(takesBleLinks({ connect () {} })).toBe(false)
    expect(await bluetoothRouteFor({ connect () {} }, EID)).toBeNull()
    expect(printer.calls).toEqual([])
  })

  it('hangs up on a printer nearby that is not the one asked for', async () => {
    const printer = fakePrinter({ infoValue: info(0, 182, OTHER_EID) })
    const { endpoint } = fakeEndpoint(OTHER_EID)
    useBluetoothFor(EID, printer.device)
    await expect(bluetoothRouteFor(endpoint, EID)).rejects.toThrow(/not the one asked for/)
    expect(printer.calls[printer.calls.length - 1]).toBe('disconnect')
  })
})

describe('remoteRouteLabel (SPEC 21.12)', () => {
  it('remoteRouteLabel carrying', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const printer = fakePrinter()
      const { endpoint } = fakeEndpoint()
      useBluetoothFor(EID, printer.device)
      await bluetoothRouteFor(endpoint, EID)
      await vi.advanceTimersByTimeAsync(100)
      printer.notify(new Uint8Array([7]))
      await vi.advanceTimersByTimeAsync(1500)
      expect(remoteRouteLabel(EID)).toBe('Via Bluetooth')
      expect(remoteRouteIcon(EID)).toBe('bluetooth')
      // Rule 1 wins even when the relay session is also up.
      Vue.set(cloudState.status, EID, { reachable: true, via: 'relay', updatedAt: Date.now() })
      expect(remoteRouteLabel(EID)).toBe('Via Bluetooth')
      expect(remoteRouteIcon(EID)).toBe('bluetooth')
    } finally {
      vi.useRealTimers()
    }
  })

  it('relay up', () => {
    Vue.set(cloudState.status, EID, { reachable: true, via: 'relay', updatedAt: Date.now() })
    expect(remoteRouteLabel(EID)).toBe('Over the cloud')
    expect(remoteRouteLabel(EID.toUpperCase())).toBe('Over the cloud')
    expect(remoteRouteIcon(EID)).toBe('cloud')
  })

  it('dropped', async () => {
    const printer = fakePrinter()
    const { endpoint } = fakeEndpoint()
    useBluetoothFor(EID, printer.device)
    const link = await bluetoothRouteFor(endpoint, EID)
    printer.drop()
    await link!.closed
    await Promise.resolve()
    expect(remoteRouteLabel(EID)).toBe('Bluetooth dropped')
    expect(remoteRouteIcon(EID)).toBe('bluetooth')
  })

  it('dropped with a stale relay status reads Bluetooth dropped', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const printer = fakePrinter()
      const { endpoint } = fakeEndpoint()
      useBluetoothFor(EID, printer.device)
      await bluetoothRouteFor(endpoint, EID)
      await vi.advanceTimersByTimeAsync(100)
      printer.notify(new Uint8Array([7]))
      await vi.advanceTimersByTimeAsync(1500)
      Vue.set(cloudState.status, EID, { reachable: true, via: 'relay', updatedAt: Date.now() })
      expect(remoteRouteLabel(EID)).toBe('Via Bluetooth')
      await vi.advanceTimersByTimeAsync(100)
      noteBluetoothDropped(EID, 'The Bluetooth link dropped.')
      expect(bluetoothCarrying(EID)).toBe(false)
      expect(remoteRouteLabel(EID)).toBe('Bluetooth dropped')
      expect(remoteRouteIcon(EID)).toBe('bluetooth')
    } finally {
      vi.useRealTimers()
    }
  })

  it.each([
    { description: 'dropped then the relay answers reads Over the cloud', via: 'relay', label: 'Over the cloud', icon: 'cloud' },
    { description: 'fresh status over Bluetooth after the drop reads Bluetooth dropped', via: 'bluetooth', label: 'Bluetooth dropped', icon: 'bluetooth' }
  ] as const)('$description', async ({ via, label, icon }) => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const printer = fakePrinter()
      const { endpoint } = fakeEndpoint()
      useBluetoothFor(EID, printer.device)
      await bluetoothRouteFor(endpoint, EID)
      await vi.advanceTimersByTimeAsync(100)
      printer.notify(new Uint8Array([7]))
      await vi.advanceTimersByTimeAsync(1500)
      Vue.set(cloudState.status, EID, { reachable: true, via: 'relay', updatedAt: Date.now() })
      expect(remoteRouteLabel(EID)).toBe('Via Bluetooth')
      await vi.advanceTimersByTimeAsync(100)
      noteBluetoothDropped(EID, 'The Bluetooth link dropped.')
      expect(bluetoothCarrying(EID)).toBe(false)
      expect(remoteRouteLabel(EID)).toBe('Bluetooth dropped')
      await vi.advanceTimersByTimeAsync(100)
      Vue.set(cloudState.status, EID, { reachable: true, via, updatedAt: Date.now() })
      expect(remoteRouteLabel(EID)).toBe(label)
      expect(remoteRouteIcon(EID)).toBe(icon)
    } finally {
      vi.useRealTimers()
    }
  })

  it('nothing up', () => {
    expect(remoteRouteLabel(EID)).toBe('Not connected')
    expect(remoteRouteIcon(EID)).toBe('cloud')
    Vue.set(cloudState.status, EID, { reachable: false, error: 'offline', updatedAt: Date.now() })
    expect(remoteRouteLabel(EID)).toBe('Not connected')
    expect(remoteRouteLabel(null)).toBe('Not connected')
    expect(remoteRouteLabel(undefined)).toBe('Not connected')
  })
})

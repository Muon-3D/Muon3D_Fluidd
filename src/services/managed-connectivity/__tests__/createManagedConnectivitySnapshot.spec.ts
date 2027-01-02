import { describe, expect, it } from 'vitest'
import { createManagedConnectivitySnapshot } from '../createManagedConnectivitySnapshot'
import type { MergedLocalPrinter } from '../types'

function printer (over: Partial<MergedLocalPrinter> = {}): MergedLocalPrinter {
  return {
    id: 'http://fake-printer.local',
    name: 'Fake Printer',
    endpoint: 'http://fake-printer.local',
    source: 'local-discovery',
    isCurrent: false,
    ...over
  }
}

describe('createManagedConnectivitySnapshot without the iroh transport', () => {
  it('reports the exact preview shape, with the transport unavailable', () => {
    const snapshot = createManagedConnectivitySnapshot({ mergedLocalPrinters: [], irohTransportAvailable: false })

    expect(snapshot).toEqual({
      contractVersion: 1,
      mode: 'preview-local-only',
      capabilities: {
        localDiscovery: { availability: 'available', integration: 'merged' },
        irohTransport: { availability: 'unavailable', integration: 'shared' },
        pairingCeremony: { availability: 'unavailable', integration: 'unmerged' },
        managedAuthentication: { availability: 'unavailable', integration: 'absent' },
        managedFleet: { availability: 'unavailable', integration: 'absent' }
      },
      flows: {
        onboarding: { availability: 'unavailable', blockedBy: 'managedAuthentication' },
        printerLinking: { availability: 'unavailable', blockedBy: 'irohTransport' },
        fleet: { availability: 'unavailable', blockedBy: 'managedFleet' }
      },
      localPrinters: [],
      managedPrinters: []
    })
  })

  it('blocks printer linking at the transport, the first missing piece', () => {
    const snapshot = createManagedConnectivitySnapshot({ mergedLocalPrinters: [], irohTransportAvailable: false })
    expect(snapshot.flows.printerLinking).toEqual({ availability: 'unavailable', blockedBy: 'irohTransport' })
    expect(snapshot.capabilities.irohTransport.availability).toBe('unavailable')
  })
})

describe('createManagedConnectivitySnapshot with the iroh transport', () => {
  it('reports the transport available, and linking blocked later, at pairing', () => {
    const snapshot = createManagedConnectivitySnapshot({ mergedLocalPrinters: [], irohTransportAvailable: true })
    expect(snapshot.capabilities.irohTransport).toEqual({ availability: 'available', integration: 'shared' })
    expect(snapshot.flows.printerLinking).toEqual({ availability: 'unavailable', blockedBy: 'pairingCeremony' })
  })

  it('leaves the other flows blocked where they were', () => {
    const snapshot = createManagedConnectivitySnapshot({ mergedLocalPrinters: [], irohTransportAvailable: true })
    expect(snapshot.flows.onboarding).toEqual({ availability: 'unavailable', blockedBy: 'managedAuthentication' })
    expect(snapshot.flows.fleet).toEqual({ availability: 'unavailable', blockedBy: 'managedFleet' })
    expect(snapshot.capabilities.pairingCeremony).toEqual({ availability: 'unavailable', integration: 'unmerged' })
    expect(snapshot.capabilities.managedAuthentication).toEqual({ availability: 'unavailable', integration: 'absent' })
    expect(snapshot.capabilities.managedFleet).toEqual({ availability: 'unavailable', integration: 'absent' })
  })
})

describe('createManagedConnectivitySnapshot local printers', () => {
  it('lists the merged local printers as local-only, in the order given', () => {
    const first = printer({ id: 'http://one.local', name: 'One', isCurrent: true })
    const second = printer({ id: 'http://two.local', name: 'Two', source: 'saved-local' })
    const snapshot = createManagedConnectivitySnapshot({
      mergedLocalPrinters: [first, second],
      irohTransportAvailable: false
    })

    expect(snapshot.localPrinters).toEqual([
      { ...first, access: 'local' },
      { ...second, access: 'local' }
    ])
    expect(snapshot.managedPrinters).toEqual([])
  })

  it('does not write access back onto the printers it was given', () => {
    const given = printer()
    createManagedConnectivitySnapshot({ mergedLocalPrinters: [given], irohTransportAvailable: true })
    expect(given).not.toHaveProperty('access')
    expect(given).toEqual(printer())
  })

  it('keeps an empty list empty', () => {
    const snapshot = createManagedConnectivitySnapshot({ mergedLocalPrinters: [], irohTransportAvailable: true })
    expect(snapshot.localPrinters).toEqual([])
  })
})

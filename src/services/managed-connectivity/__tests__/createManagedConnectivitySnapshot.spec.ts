import { describe, expect, it } from 'vitest'
import { createManagedConnectivitySnapshot } from '../createManagedConnectivitySnapshot'
import type { MergedLocalPrinter } from '../types'

function mergedPrinter (over: Partial<MergedLocalPrinter> = {}): MergedLocalPrinter {
  return {
    id: 'http://boxwood.local',
    name: 'Boxwood',
    endpoint: 'http://boxwood.local',
    source: 'local-discovery',
    isCurrent: true,
    ...over
  }
}

describe('createManagedConnectivitySnapshot', () => {
  it('is a preview-local-only snapshot at contract version 1, with no managed printers', () => {
    const snapshot = createManagedConnectivitySnapshot({ mergedLocalPrinters: [], irohTransportAvailable: false })

    expect(snapshot.contractVersion).toBe(1)
    expect(snapshot.mode).toBe('preview-local-only')
    expect(snapshot.managedPrinters).toEqual([])
    expect(snapshot.localPrinters).toEqual([])
  })

  it('marks iroh transport available only when told it is, and blocks linking on it otherwise', () => {
    const available = createManagedConnectivitySnapshot({ mergedLocalPrinters: [], irohTransportAvailable: true })
    const unavailable = createManagedConnectivitySnapshot({ mergedLocalPrinters: [], irohTransportAvailable: false })

    expect(available.capabilities.irohTransport).toEqual({ availability: 'available', integration: 'shared' })
    expect(available.flows.printerLinking).toEqual({ availability: 'unavailable', blockedBy: 'pairingCeremony' })

    expect(unavailable.capabilities.irohTransport).toEqual({ availability: 'unavailable', integration: 'shared' })
    expect(unavailable.flows.printerLinking).toEqual({ availability: 'unavailable', blockedBy: 'irohTransport' })
  })

  it('keeps the other capabilities and flows blocked regardless of transport availability', () => {
    for (const irohTransportAvailable of [true, false]) {
      const snapshot = createManagedConnectivitySnapshot({ mergedLocalPrinters: [], irohTransportAvailable })

      expect(snapshot.capabilities.localDiscovery).toEqual({ availability: 'available', integration: 'merged' })
      expect(snapshot.capabilities.pairingCeremony).toEqual({ availability: 'unavailable', integration: 'unmerged' })
      expect(snapshot.capabilities.managedAuthentication).toEqual({ availability: 'unavailable', integration: 'absent' })
      expect(snapshot.capabilities.managedFleet).toEqual({ availability: 'unavailable', integration: 'absent' })
      expect(snapshot.flows.onboarding).toEqual({ availability: 'unavailable', blockedBy: 'managedAuthentication' })
      expect(snapshot.flows.fleet).toEqual({ availability: 'unavailable', blockedBy: 'managedFleet' })
    }
  })

  it('marks every merged local printer local, preserving its fields and order', () => {
    const first = mergedPrinter()
    const second = mergedPrinter({ id: 'http://walnut.local', name: 'Walnut', source: 'saved-local', isCurrent: false })

    const snapshot = createManagedConnectivitySnapshot({
      mergedLocalPrinters: [first, second],
      irohTransportAvailable: true
    })

    expect(snapshot.localPrinters).toEqual([
      { ...first, access: 'local' },
      { ...second, access: 'local' }
    ])
  })

  it('does not mutate the merged printers it is given', () => {
    const printer = mergedPrinter()

    const snapshot = createManagedConnectivitySnapshot({
      mergedLocalPrinters: [printer],
      irohTransportAvailable: true
    })

    expect(printer).not.toHaveProperty('access')
    expect(snapshot.localPrinters[0]).not.toBe(printer)
    snapshot.localPrinters[0].name = 'Changed'
    expect(printer.name).toBe('Boxwood')
  })

  it('returns fresh containers on each call', () => {
    const options = { mergedLocalPrinters: [mergedPrinter()], irohTransportAvailable: true }
    const a = createManagedConnectivitySnapshot(options)
    const b = createManagedConnectivitySnapshot(options)

    expect(a).toEqual(b)
    expect(a.localPrinters).not.toBe(b.localPrinters)
    expect(a.managedPrinters).not.toBe(b.managedPrinters)
    expect(a.capabilities).not.toBe(b.capabilities)
  })
})

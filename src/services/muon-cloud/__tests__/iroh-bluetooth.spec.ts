import { afterEach, describe, expect, it, vi } from 'vitest'
import { dialPrinter } from '../iroh'
import { bluetoothDropped, leaveBluetoothRoute, stopUsingBluetoothFor, useBluetoothFor } from '@/services/muon-ble/link'
import { EID, fakeEndpoint, fakePrinter } from '@/services/muon-ble/__tests__/fakes'

afterEach(() => stopUsingBluetoothFor(EID))

function endpoint (connect: (id: string) => Promise<unknown>, ble = fakeEndpoint()) {
  return {
    ...ble.endpoint,
    endpointId: () => 'me',
    secretKey: () => new Uint8Array(32),
    connect: vi.fn(connect),
    close: async () => {}
  } as any
}

describe('dialPrinter', () => {
  it('brings the Bluetooth link up before dialling a printer the person opened over Bluetooth', async () => {
    const printer = fakePrinter()
    const ble = fakeEndpoint()
    const order: string[] = []
    ble.endpoint.addLink.mockImplementationOnce((...args: any[]) => {
      order.push('link')
      return fakeEndpoint().endpoint.addLink(...(args as [string, number]))
    })
    const ep = endpoint(async id => { order.push(`connect ${id.slice(0, 8)}`); return { printerId: () => id } }, ble)
    useBluetoothFor(EID, printer.device)
    await dialPrinter(ep, EID)
    expect(order).toEqual(['link', `connect ${EID.slice(0, 8)}`])
    // The explicit choice is held: "auto" would include the relay.
    expect(ep.connect).toHaveBeenCalledWith(EID, 'bluetooth')
  })

  it('holds the Bluetooth route on connectAs too, and leaves other opens on auto', async () => {
    const printer = fakePrinter()
    const connectAs = vi.fn(async (id: string) => ({ printerId: () => id }))
    const ble = fakeEndpoint()
    const ep = { ...endpoint(async id => ({ printerId: () => id }), ble), connectAs }
    useBluetoothFor(EID, printer.device)
    await dialPrinter(ep, EID)
    expect(connectAs.mock.calls[0].slice(5)).toEqual([undefined, 'bluetooth'])
    const other = { ...endpoint(async id => ({ printerId: () => id })), connectAs: vi.fn(async (id: string) => ({ printerId: () => id })) }
    await dialPrinter(other, 'f'.repeat(64))
    expect(other.connectAs.mock.calls[0]).toHaveLength(5)
  })

  it('dials cloud explicitly while BLE is still up and retires a silent radio without dropping cloud', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const printer = fakePrinter()
      const ep = endpoint(async id => ({ printerId: () => id }))
      useBluetoothFor(EID, printer.device)
      await dialPrinter(ep, EID)
      leaveBluetoothRoute(EID)
      await dialPrinter(ep, EID)
      expect(ep.connect).toHaveBeenLastCalledWith(EID, 'cloud')
      expect(printer.calls).not.toContain('disconnect')
      await vi.advanceTimersByTimeAsync(21000)
      expect(printer.calls).toContain('disconnect')
      expect(bluetoothDropped(EID)).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('dials through the relay alone for any other printer', async () => {
    const ble = fakeEndpoint()
    const ep = endpoint(async id => ({ printerId: () => id }), ble)
    await dialPrinter(ep, EID)
    expect(ble.endpoint.addLink).not.toHaveBeenCalled()
    expect(ep.connect).toHaveBeenCalledWith(EID)
  })

  it('does not try the relay when an explicit Bluetooth open fails', async () => {
    const printer = fakePrinter({ answers: false })
    const ep = endpoint(async () => { throw new Error('no route to the printer') })
    useBluetoothFor(EID, printer.device)
    // The link's HELLO times out after 10 s by default; the fake printer never answers.
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const dialled = expect(dialPrinter(ep, EID)).rejects
        .toThrow(/Couldn't reach the printer over Bluetooth: The Bluetooth handshake timed out/)
      await vi.advanceTimersByTimeAsync(11_000)
      await dialled
      expect(ep.connect).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('gives the relay error when no Bluetooth was asked for', async () => {
    const ep = endpoint(async () => { throw new Error('no route to the printer') })
    await expect(dialPrinter(ep, EID)).rejects.toThrow('no route to the printer')
  })

  it('closes the session on a Bluetooth drop and blocks background redials', async () => {
    const printer = fakePrinter()
    const close = vi.fn()
    const ep = endpoint(async () => ({ printerId: () => EID, close }))
    useBluetoothFor(EID, printer.device)
    await dialPrinter(ep, EID)
    printer.drop()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(close).toHaveBeenCalledOnce()
    await expect(dialPrinter(ep, EID)).rejects.toThrow(/Bluetooth dropped/)
    expect(ep.connect).toHaveBeenCalledOnce()
  })
})

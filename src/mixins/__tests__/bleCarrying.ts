import { vi } from 'vitest'
import { bluetoothRouteFor, stopUsingBluetoothFor, useBluetoothFor } from '@/services/muon-ble/link'
import { fakeEndpoint, fakePrinter } from '@/services/muon-ble/__tests__/fakes'

let undo: (() => void) | null = null

/** Real route state: Bluetooth chosen for `id`, the link up, and the printer heard on it, so the session really is carried by it. Undo with undoCarry(). */
export async function carryOverBluetooth (id: string) {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  const printer = fakePrinter()
  const { endpoint } = fakeEndpoint(id)
  useBluetoothFor(id, printer.device)
  await bluetoothRouteFor(endpoint, id)
  await vi.advanceTimersByTimeAsync(100)
  printer.notify(new Uint8Array([7]))
  await vi.advanceTimersByTimeAsync(1500)
  undo = () => { stopUsingBluetoothFor(id); vi.useRealTimers() }
}

/** Call from afterEach. */
export function undoCarry () { undo?.(); undo = null }

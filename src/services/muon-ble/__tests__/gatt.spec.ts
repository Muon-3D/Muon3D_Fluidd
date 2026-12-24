/**
 * KAN-13413: a radio connection that goes down in its first moments and comes back, as Windows does with some adapters
 * (measured 24 Dec 2026: down 240 ms after it came up, up again 210 ms later). What was asked on the lost one is never
 * answered, and there is no error to see.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { choosePrinter, MUON_BLE_SERVICE } from '../webBluetooth'
import { GATT_QUIET_MS } from '../gatt'
import { openBleLink } from '../link'
import { EID, fakeBluetooth, fakeEndpoint, fakePrinter } from './fakes'

beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true }) })
afterEach(() => { vi.useRealTimers() })

/**
 * The first `times` connections drop 240 ms after they came up; the machine brings the link back by itself 210 ms later,
 * which the page is not told. `says`: the page is told of the drop. The service question on such a connection hangs.
 */
function flaky (times: number, says: boolean) {
  const printer = fakePrinter({ name: 'muon-m1-maple-e5ca' })
  const server = printer.device.gatt
  const { connect, getPrimaryService } = server
  let left = times
  let bad = false
  const lookups: number[] = []
  server.connect = async () => {
    const connected = await connect()
    bad = left-- > 0
    if (bad && says) setTimeout(() => { if (bad) server.disconnect() }, 240)
    return connected
  }
  server.getPrimaryService = async (uuid: string) => {
    if (uuid === MUON_BLE_SERVICE) lookups.push(printer.calls.filter(c => c === 'connect').length)
    if (bad) return new Promise(() => {})
    return getPrimaryService(uuid)
  }
  return { ...printer, lookups }
}

describe('a connection that goes down in its first moments', () => {
  it.each([
    ['the browser says so', true, 1500],
    ['the browser says nothing: silence', false, GATT_QUIET_MS[0] + 1500]
  ] as const)('%s: connected again on the same press, and everything is looked up afresh', async (_what, says, within) => {
    const printer = flaky(1, says)
    const { bt } = fakeBluetooth({ chosen: printer.device })
    const picking = choosePrinter()
    await vi.advanceTimersByTimeAsync(within)
    expect((await picking).info.endpointId).toBe(EID)
    // One press, one list.
    expect(bt.requestDevice).toHaveBeenCalledTimes(1)
    expect(printer.lookups).toEqual([1, 2])
  })

  it.each([
    ['the browser says so', true, 3000],
    ['the browser says nothing: silence', false, GATT_QUIET_MS[0] + 3000]
  ] as const)('while the link is set up, %s: made again, and the printer opens', async (_what, says, within) => {
    const printer = flaky(1, says)
    const { endpoint } = fakeEndpoint()
    const opening = openBleLink(endpoint, printer.device)
    await vi.advanceTimersByTimeAsync(within)
    const link = await opening
    expect(link.isOpen()).toBe(true)
    expect(printer.lookups).toEqual([1, 2])
    // Nothing the lost connection left behind hears the new one twice.
    expect(printer.calls.filter(c => c === 'notify')).toHaveLength(1)
  })

  it('every time: four tries, then it says so by the printer\'s name', async () => {
    const printer = flaky(99, true)
    fakeBluetooth({ chosen: printer.device })
    const failed = expect(choosePrinter()).rejects.toThrow("Maple's Bluetooth connection dropped.")
    await vi.advanceTimersByTimeAsync(20_000)
    await failed
    // The four tries, and the pause and four more of a first pick after the browser's Pair step.
    expect(printer.calls.filter(c => c === 'connect').length).toBeGreaterThanOrEqual(4)
  })

  it('silent every time: it gives up in half a minute, not after a minute and a half', async () => {
    const printer = flaky(99, false)
    fakeBluetooth({ chosen: printer.device })
    const failed = expect(choosePrinter()).rejects.toThrow("Maple's Bluetooth connection dropped.")
    await vi.advanceTimersByTimeAsync(30_000)
    await failed
  })
})

describe('the connection a pick was read over', () => {
  it('is used for the opening that follows, not made again', async () => {
    const printer = fakePrinter()
    fakeBluetooth({ chosen: printer.device })
    await choosePrinter()
    expect(printer.calls).not.toContain('disconnect')
    const { endpoint } = fakeEndpoint()
    const link = await openBleLink(endpoint, printer.device)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(link.isOpen()).toBe(true)
    expect(printer.calls).not.toContain('disconnect')
  })

  it('is let go of after a few seconds when nothing follows', async () => {
    const printer = fakePrinter()
    fakeBluetooth({ chosen: printer.device })
    await choosePrinter()
    await vi.advanceTimersByTimeAsync(4_100)
    expect(printer.calls[printer.calls.length - 1]).toBe('disconnect')
  })
})

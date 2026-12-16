import { afterEach, expect, it, vi } from 'vitest'
import { ConnectTiming, summarize } from '../timing'
import { choosePrinter } from '../webBluetooth'
import { openBleLink } from '../link'
import { EID, fakeBluetooth, fakeEndpoint, fakePrinter, removeBluetooth } from './fakes'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  removeBluetooth()
  sessionStorage.removeItem('muon.ble.timing')
})

it('is opt-in and tolerates blocked browser storage', () => {
  expect(ConnectTiming.chooser()).toBeUndefined()
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
  expect(ConnectTiming.opening({})).toBeUndefined()
})

it('counts both GATT sessions and reports only durations, once for the matching status', async () => {
  sessionStorage.setItem('muon.ble.timing', '1')
  const info = vi.spyOn(console, 'info').mockImplementation(() => {})
  vi.spyOn(console, 'table').mockImplementation(() => {})
  let now = 0
  vi.spyOn(performance, 'now').mockImplementation(() => ++now)
  const { device } = fakePrinter()
  fakeBluetooth({ chosen: device })
  await choosePrinter()
  const link = await openBleLink(fakeEndpoint().endpoint, device)
  ConnectTiming.authenticated(link, EID)
  ConnectTiming.firstStatus('other', true)
  expect(info).not.toHaveBeenCalled()
  ConnectTiming.firstStatus(EID, false)
  expect(info).not.toHaveBeenCalled()
  now += 1000
  ConnectTiming.confirmRadio(EID)
  ConnectTiming.firstStatus(EID, true)
  expect(info).toHaveBeenCalledOnce()
  expect(info).toHaveBeenCalledWith('BLE connect (ms)', {
    chooser: 1, gatt: 2, discovery: 2, handshake: 1, firstStatus: 1
  })
  await link.disconnect()
})

it('uses the median and nearest-rank p90, excluding skipped choosers', () => {
  const rows = Array.from({ length: 10 }, (_, i) => ({ gatt: 10 - i }))
  expect(summarize(rows)).toContainEqual({ phase: 'gatt', n: 10, median: 5.5, p90: 9 })
  expect(summarize(rows)).toContainEqual({ phase: 'chooser', n: 0, median: null, p90: null })
})

it('releases a hung INFO read without retrying or continuing a stale connection', async () => {
  vi.useFakeTimers()
  const { device, calls } = fakePrinter()
  fakeBluetooth({ chosen: device })
  let resume!: () => void
  device.gatt.connect = () => new Promise(resolve => { resume = () => resolve(device.gatt) })
  const failed = expect(choosePrinter()).rejects.toThrow('timed out')
  await vi.advanceTimersByTimeAsync(20_000)
  await failed
  resume()
  await vi.runAllTimersAsync()
  expect(calls).toEqual(['disconnect'])
})

it.each(['chooser', 'link'])('counts failed GATT and discovery attempts on the %s path without retry pauses', async path => {
  vi.useFakeTimers()
  vi.spyOn(performance, 'now').mockImplementation(() => Date.now())
  sessionStorage.setItem('muon.ble.timing', '1')
  const info = vi.spyOn(console, 'info').mockImplementation(() => {})
  vi.spyOn(console, 'table').mockImplementation(() => {})
  const { device } = fakePrinter()
  fakeBluetooth({ chosen: device })
  const { connect, getPrimaryService } = device.gatt
  let attempts = 0
  device.gatt.connect = async () => {
    if (++attempts === 1) {
      vi.advanceTimersByTime(9500)
      throw new DOMException('Disconnected', 'NetworkError')
    }
    vi.advanceTimersByTime(30)
    return connect()
  }
  device.gatt.getPrimaryService = async (uuid: string) => {
    if (attempts === 2) {
      vi.advanceTimersByTime(400)
      throw new DOMException('Disconnected', 'NetworkError')
    }
    vi.advanceTimersByTime(20)
    return getPrimaryService(uuid)
  }
  if (path === 'chooser') {
    const pick = choosePrinter()
    await vi.advanceTimersByTimeAsync(2000)
    await pick
    Object.assign(device.gatt, { connect, getPrimaryService })
  }
  const opening = openBleLink(fakeEndpoint().endpoint, device)
  await vi.advanceTimersByTimeAsync(3000)
  const link = await opening
  ConnectTiming.authenticated(link, EID)
  ConnectTiming.firstStatus(EID, true)
  expect(info).toHaveBeenCalledWith('BLE connect (ms)', expect.objectContaining({ gatt: 9560, discovery: 420 }))
  await link.disconnect()
})

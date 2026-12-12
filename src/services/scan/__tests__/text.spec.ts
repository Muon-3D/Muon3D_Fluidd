import { describe, expect, it } from 'vitest'
import {
  CLOUD_ACCOUNT,
  CLOUD_NEARBY,
  OFFLINE_WHY,
  SCAN_TIMEOUT_MS,
  emptyLine,
  foundAnything,
  newScanState,
  progressLine,
  type ScanState
} from '../text'
import type { NearbyPrinter } from '@/services/muon-ble/nearby'

const heard = { deviceId: 'fake-device-1' } as NearbyPrinter

function state (over: Partial<ScanState> = {}): ScanState {
  return { ...newScanState(), ...over }
}

describe('newScanState', () => {
  it('starts idle with nothing heard, found or tried', () => {
    expect(newScanState()).toEqual({
      phase: 'idle',
      cloud: 'idle',
      cloudWhy: null,
      bluetooth: 'idle',
      bluetoothWhy: null,
      heard: null,
      secure: [],
      local: [],
      tried: []
    })
  })

  it('gives each call its own arrays', () => {
    const a = newScanState()
    const b = newScanState()
    a.secure.push({ id: 'p1', name: 'Fake One', secureName: 'fake-one', url: 'https://fake-one.example.test/' })
    a.tried.push('fake tried')
    expect(b.secure).toEqual([])
    expect(b.tried).toEqual([])
  })

  it('keeps the words and timeout the scan shows', () => {
    expect(CLOUD_ACCOUNT).toBe("your printers' secure addresses")
    expect(CLOUD_NEARBY).toBe('the Muon3D list of printers on this network')
    expect(SCAN_TIMEOUT_MS).toBe(6000)
    expect(OFFLINE_WHY).toContain("Couldn't reach the Muon3D service")
    expect(OFFLINE_WHY).toContain('Check your internet connection.')
  })
})

describe('progressLine', () => {
  it.each([
    [{ cloud: 'running' as const, bluetooth: 'running' as const }, 'Scanning: checking your printers on this network… searching Bluetooth…'],
    [{ cloud: 'running' as const }, 'Scanning: checking your printers on this network…'],
    [{ bluetooth: 'running' as const }, 'Scanning: searching Bluetooth…'],
    [{}, 'Scanning…'],
    [{ cloud: 'done' as const, bluetooth: 'done' as const }, 'Scanning…'],
    [{ cloud: 'skipped' as const, bluetooth: 'skipped' as const }, 'Scanning…'],
    [{ cloud: 'idle' as const, bluetooth: 'running' as const }, 'Scanning: searching Bluetooth…']
  ])('for %j shows %s', (over, line) => {
    expect(progressLine(state(over))).toBe(line)
  })
})

describe('foundAnything', () => {
  it('is false when the scan has nothing to list', () => {
    expect(foundAnything(newScanState())).toBe(false)
    expect(foundAnything(state({ phase: 'done', tried: ['fake tried'] }))).toBe(false)
  })

  it('is true for a secure printer alone', () => {
    expect(foundAnything(state({
      secure: [{ id: 'p1', name: 'Fake One', secureName: 'fake-one', url: 'https://fake-one.example.test/' }]
    }))).toBe(true)
  })

  it('is true for a local printer alone', () => {
    expect(foundAnything(state({
      local: [{ id: 'p2', name: 'Fake Two', host: '192.0.2.10', url: 'http://192.0.2.10/' }]
    }))).toBe(true)
  })

  it('is true for a printer heard over Bluetooth alone', () => {
    expect(foundAnything(state({ heard }))).toBe(true)
  })
})

describe('emptyLine', () => {
  it('names what was tried', () => {
    expect(emptyLine(state({ tried: ["your printers' secure addresses", 'Bluetooth'] })))
      .toBe("No printers found. Tried: your printers' secure addresses, Bluetooth.")
  })

  it('says nothing could be checked when nothing was tried', () => {
    expect(emptyLine(newScanState())).toBe('No printers found. Tried: nothing could be checked.')
  })

  it('keeps a single tried item without a comma', () => {
    expect(emptyLine(state({ tried: ['Bluetooth'] }))).toBe('No printers found. Tried: Bluetooth.')
  })
})

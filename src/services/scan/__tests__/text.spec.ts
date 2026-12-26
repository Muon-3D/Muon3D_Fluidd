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

const heard = { deviceId: 'd1', localName: 'muon-hazel-1111', display: 'Hazel · 1111' } as NearbyPrinter

function state (over: Partial<ScanState> = {}): ScanState {
  return { ...newScanState(), ...over }
}

describe('scan text constants', () => {
  it('names the two cloud sources and the timeout', () => {
    expect(CLOUD_ACCOUNT).toBe("your printers' secure addresses")
    expect(CLOUD_NEARBY).toBe('the Muon3D list of printers on this network')
    expect(SCAN_TIMEOUT_MS).toBe(6000)
  })

  it('explains an unreachable service in one line', () => {
    expect(OFFLINE_WHY).toBe("Couldn't reach the Muon3D service from here, so your account's printers and the same-network list were not checked. Check your internet connection.")
  })
})

describe('newScanState', () => {
  it('starts idle and empty', () => {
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

  it('returns fresh arrays each call', () => {
    const a = newScanState()
    const b = newScanState()
    a.secure.push({ id: 'p1', name: 'Sloe', secureName: 'sloe.example', url: 'https://sloe.example/' })
    a.tried.push('cloud')
    expect(b.secure).toEqual([])
    expect(b.tried).toEqual([])
  })
})

describe('progressLine', () => {
  it('is the bare line when nothing is running', () => {
    expect(progressLine(state())).toBe('Scanning…')
    expect(progressLine(state({ cloud: 'done', bluetooth: 'skipped' }))).toBe('Scanning…')
  })

  it('names the cloud check while it runs', () => {
    expect(progressLine(state({ cloud: 'running' }))).toBe('Scanning: checking your printers on this network…')
  })

  it('names Bluetooth while it runs', () => {
    expect(progressLine(state({ bluetooth: 'running' }))).toBe('Scanning: searching Bluetooth…')
  })

  it('names both, cloud first, when both run', () => {
    expect(progressLine(state({ cloud: 'running', bluetooth: 'running' })))
      .toBe('Scanning: checking your printers on this network… searching Bluetooth…')
  })
})

describe('foundAnything', () => {
  it('is false for a fresh or finished-but-empty scan', () => {
    expect(foundAnything(state())).toBe(false)
    expect(foundAnything(state({ phase: 'done' }))).toBe(false)
  })

  it('is true with a secure printer', () => {
    expect(foundAnything(state({
      secure: [{ id: 'p1', name: 'Sloe', secureName: 'sloe.example', url: 'https://sloe.example/' }]
    }))).toBe(true)
  })

  it('is true with a local printer', () => {
    expect(foundAnything(state({
      local: [{ id: 'p1', name: 'Walnut', host: 'walnut.local', url: 'http://walnut.local/' }]
    }))).toBe(true)
  })

  it('is true with only a Bluetooth printer heard', () => {
    expect(foundAnything(state({ heard }))).toBe(true)
  })
})

describe('emptyLine', () => {
  it('lists what was tried', () => {
    expect(emptyLine(state({ tried: ['your printers', 'Bluetooth'] })))
      .toBe('No printers found. Tried: your printers, Bluetooth.')
  })

  it('falls back when nothing could be checked', () => {
    expect(emptyLine(state())).toBe('No printers found. Tried: nothing could be checked.')
  })
})

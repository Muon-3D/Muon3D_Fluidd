import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  compactStatus, currentPrefault, faultFromCrash, freezePrefault, installPrefaultForTest, lastPrefault, prefaultBytes, prefaultJson,
  PREFAULT_MAX_BYTES, PREFAULT_MAX_ENTRIES, PREFAULT_WINDOW_MS, recordPrefault, resetPrefault
} from '../prefault'

describe('pre-fault buffer', () => {
  beforeEach(() => installPrefaultForTest(() => 'http://printer-a'))
  afterEach(resetPrefault)

  it('window is 30 seconds', () => {
    expect(PREFAULT_WINDOW_MS).toBe(30_000)
  })

  it('records nothing until installed', () => {
    resetPrefault()
    recordPrefault('console', { line: 'x' }, 1000)
    expect(currentPrefault(1000)).toEqual([])
  })

  it('prunes by age', () => {
    recordPrefault('console', { line: 'old' }, 1_000)
    recordPrefault('console', { line: 'mid' }, 20_000)
    recordPrefault('console', { line: 'new' }, 40_000)
    expect(currentPrefault(40_000).map(e => (e.data as { line: string }).line)).toEqual(['mid', 'new'])
    expect(currentPrefault(100_000)).toEqual([])
  })

  it('caps the entry count', () => {
    for (let i = 0; i < PREFAULT_MAX_ENTRIES + 500; i++) recordPrefault('console', { n: i }, 1_000 + i % 100)
    const kept = currentPrefault(1_100)
    expect(kept).toHaveLength(PREFAULT_MAX_ENTRIES)
    expect((kept[0].data as { n: number }).n).toBe(500)
  })

  it('caps the serialized size at about 1 MiB', () => {
    const big = 'x'.repeat(480)
    for (let i = 0; i < 4000; i++) recordPrefault('console', { line: big, i }, 5_000)
    const size = JSON.stringify(currentPrefault(5_000)).length
    expect(size).toBeLessThanOrEqual(PREFAULT_MAX_BYTES * 1.1)
    expect(currentPrefault(5_000).length).toBeLessThan(4000)
  })

  it('redacts every string, and cuts long ones', () => {
    recordPrefault('console', { line: 'login jack@example.test from 192.168.1.20', nested: { a: 'Bearer abc' }, long: 'y'.repeat(900) }, 1_000)
    const data = currentPrefault(1_000)[0].data as { line: string, nested: { a: string }, long: string }
    expect(data.line).toBe('login [redacted] from [redacted]')
    expect(data.nested.a).toBe('Bearer [redacted]')
    expect(data.long.length).toBe(500)
  })

  it('freezes on a fault: the copy does not change when the buffer moves on', () => {
    recordPrefault('console', { line: 'before' }, 10_000)
    const snap = freezePrefault('klippy_error_mcu', 11_000)!
    expect(snap.reason).toBe('klippy_error_mcu')
    const n = snap.entries.length
    recordPrefault('console', { line: 'after' }, 12_000)
    expect(lastPrefault()!.entries).toHaveLength(n)
    expect(Object.isFrozen(lastPrefault())).toBe(true)
    expect(snap.entries.at(-1)!.kind).toBe('fault')
  })

  it('keeps only the last snapshot, and only for the same printer', () => {
    freezePrefault('klippy_shutdown', 1_000)
    freezePrefault('klippy_error', 2_000)
    expect(lastPrefault()!.reason).toBe('klippy_error')
    expect(lastPrefault('http://printer-b')).toBeNull()
  })

  it('counts its size and serializes as prefault.json', () => {
    recordPrefault('status', { toolhead: { homed_axes: 'xyz' } }, 1_000)
    const snap = freezePrefault('klippy_error', 1_500)!
    const json = JSON.parse(prefaultJson(snap))
    expect(json.window_ms).toBe(30_000)
    expect(json.entries[0]).toMatchObject({ t: 1_000, kind: 'status' })
    expect(prefaultBytes(snap)).toBe(prefaultJson(snap).length)
  })

  it('keeps a fixed list of status fields and never a file name', () => {
    const kept = compactStatus({
      extruder: { temperature: 210.2, target: 215, extra: 1 },
      print_stats: { state: 'printing', filename: 'secret_part.gcode', info: { current_layer: 4, total_layer: 9 } },
      virtual_sdcard: { file_path: '/x/secret.gcode', progress: 0.4 },
      toolhead: { position: [1, 2, 3, 4], homed_axes: 'xyz' },
      mcu: { last_stats: { mcu_awake: 0.1 } },
      gcode_move: { speed: 5 }
    })!
    expect(JSON.stringify(kept)).not.toContain('secret')
    expect(kept.extruder).toEqual({ temperature: 210.2, target: 215 })
    expect(kept.print_stats).toEqual({ state: 'printing', layer_current_layer: 4, layer_total_layer: 9 })
    expect(kept).not.toHaveProperty('gcode_move')
    expect(compactStatus({ gcode_move: {} })).toBeNull()
  })
})

describe('pre-fault snapshots', () => {
  beforeEach(() => installPrefaultForTest(() => 'http://printer-a'))
  afterEach(resetPrefault)

  it('a client crash does not replace the printer-fault snapshot', () => {
    freezePrefault('klippy_error_mcu', 1_000)
    faultFromCrash('App: boom @ a.ts')
    expect(lastPrefault()!.reason).toBe('klippy_error_mcu')
  })

  it('a client crash is kept when there was no printer fault', () => {
    faultFromCrash('App: boom @ a.ts')
    expect(lastPrefault()!.reason).toBe('client_crash')
  })
})

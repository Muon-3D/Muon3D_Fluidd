import { describe, expect, it } from 'vitest'
import { TRACKPAD_LIVE_PRINTING_REASON, TRACKPAD_LIVE_REASON, TRACKPAD_MODE_KEY, hasMuonJog, readTrackpadMode, trackpadLiveGate, writeTrackpadMode } from '../trackpad-mode'

const memory = (initial?: string) => {
  const m = new Map<string, string>(initial ? [[TRACKPAD_MODE_KEY, initial]] : [])
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v) } }
}

describe('trackpad mode', () => {
  it('is On release by default and when storage says anything else', () => {
    expect(readTrackpadMode(memory())).toBe('release')
    expect(readTrackpadMode(memory('nonsense'))).toBe('release')
    expect(readTrackpadMode(null)).toBe('release')
  })

  it('remembers the choice on this device; whether Live runs is a separate, runtime check', () => {
    const store = memory()
    expect(writeTrackpadMode('live', store)).toBe('live')
    expect(readTrackpadMode(store)).toBe('live')
    expect(writeTrackpadMode('release', store)).toBe('release')
    expect(readTrackpadMode(store)).toBe('release')
  })

  it('survives a storage that throws', () => {
    const broken = { getItem: () => { throw new Error('blocked') }, setItem: () => { throw new Error('blocked') } }
    expect(readTrackpadMode(broken)).toBe('release')
    expect(writeTrackpadMode('release', broken)).toBe('release')
  })
})

describe('feature detection of MUON_JOG', () => {
  it('is false for a printer that says nothing of it', () => {
    expect(hasMuonJog({})).toBe(false)
    expect(hasMuonJog({ commands: { G28: {}, SET_LED: {} }, settings: { printer: {}, bed_mesh: {} }, status: undefined })).toBe(false)
    expect(hasMuonJog({ commands: null, settings: null, status: null })).toBe(false)
  })

  it('is true from the G-code commands, the config section or the status object, any one', () => {
    expect(hasMuonJog({ commands: { MUON_JOG: {} } })).toBe(true)
    expect(hasMuonJog({ commands: { muon_jog: {} } })).toBe(true)
    expect(hasMuonJog({ settings: { muon_jog: { max_ahead_xy: 15 } } })).toBe(true)
    expect(hasMuonJog({ status: { active: false, reason: '', sessions: 0 } })).toBe(true)
  })
})

describe('Live gate', () => {
  it('is closed without MUON_JOG, with the printer-update reason', () => {
    expect(trackpadLiveGate({})).toEqual({ available: false, reason: TRACKPAD_LIVE_REASON })
  })

  it('is open with MUON_JOG and no print', () => {
    expect(trackpadLiveGate({ commands: { MUON_JOG: {} }, printing: false })).toEqual({ available: true, reason: '' })
  })

  it('is closed while printing, even with MUON_JOG (KAN-2606)', () => {
    expect(trackpadLiveGate({ commands: { MUON_JOG: {} }, printing: true })).toEqual({ available: false, reason: TRACKPAD_LIVE_PRINTING_REASON })
  })
})

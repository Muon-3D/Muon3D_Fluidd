import { describe, expect, it } from 'vitest'
import { FOREIGN_STATE_LABELS, FOREIGN_STATE_TONES } from '../types'
import type { ForeignState } from '../types'

const STATES: ForeignState[] = ['connecting', 'idle', 'printing', 'paused', 'error', 'offline']

describe('foreign state presentation constants', () => {
  it('labels every state exactly as the tiles show it', () => {
    expect(FOREIGN_STATE_LABELS).toEqual({
      printing: 'Printing',
      paused: 'Paused',
      idle: 'Ready',
      connecting: 'Connecting',
      offline: 'Offline',
      error: 'Error'
    })
  })

  it('tones every state exactly as the tiles colour it', () => {
    expect(FOREIGN_STATE_TONES).toEqual({
      printing: 'run',
      paused: 'warn',
      idle: 'ok',
      connecting: 'warn',
      offline: 'off',
      error: 'err'
    })
  })

  it('covers exactly the six states, with a non-empty label for each', () => {
    expect(Object.keys(FOREIGN_STATE_LABELS).sort()).toEqual([...STATES].sort())
    expect(Object.keys(FOREIGN_STATE_TONES).sort()).toEqual([...STATES].sort())
    for (const state of STATES) {
      expect(FOREIGN_STATE_LABELS[state].trim()).not.toBe('')
      expect(['run', 'warn', 'ok', 'off', 'err']).toContain(FOREIGN_STATE_TONES[state])
    }
  })

  it('uses a distinct tone for the running, ready, offline and error states', () => {
    const tones = [FOREIGN_STATE_TONES.printing, FOREIGN_STATE_TONES.idle, FOREIGN_STATE_TONES.offline, FOREIGN_STATE_TONES.error]
    expect(new Set(tones).size).toBe(tones.length)
  })
})

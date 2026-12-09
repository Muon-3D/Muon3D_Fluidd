import { beforeEach, describe, expect, it } from 'vitest'
import { clearShareIntent, INTENT_TTL_MS, peekShareIntent, saveShareIntent, takeShareIntent } from '../intent'

describe('the share intent kept through sign-in (KAN-9366)', () => {
  beforeEach(() => localStorage.clear())

  it('keeps the printer through a reload, and hands it over once', () => {
    saveShareIntent('cloud:workshop', 'Workshop M1', 1000)
    expect(peekShareIntent(2000)).toEqual({ kind: 'share', printerKey: 'cloud:workshop', name: 'Workshop M1', at: 1000 })
    expect(peekShareIntent(2000)).not.toBeNull() // peeking uses nothing up
    expect(takeShareIntent(3000)?.printerKey).toBe('cloud:workshop')
    expect(takeShareIntent(3000)).toBeNull()
  })

  it('forgets an intent that is too old, or from the future', () => {
    saveShareIntent('k', 'n', 1000)
    expect(takeShareIntent(1000 + INTENT_TTL_MS + 1)).toBeNull()
    saveShareIntent('k', 'n', 10 * 60 * 1000)
    expect(takeShareIntent(1000)).toBeNull()
  })

  it('ignores unreadable or wrong data and clears it', () => {
    localStorage.setItem('muon.share-intent', '{not json')
    expect(takeShareIntent()).toBeNull()
    localStorage.setItem('muon.share-intent', JSON.stringify({ kind: 'other', printerKey: 'k', name: 'n', at: Date.now() }))
    expect(takeShareIntent()).toBeNull()
    expect(localStorage.getItem('muon.share-intent')).toBeNull()
  })

  it('"Not now" forgets it', () => {
    saveShareIntent('k', 'n')
    clearShareIntent()
    expect(peekShareIntent()).toBeNull()
  })

  it('does not throw when storage is blocked', () => {
    const real = Object.getOwnPropertyDescriptor(window, 'localStorage')!
    Object.defineProperty(window, 'localStorage', { get () { throw new Error('blocked') }, configurable: true })
    try {
      expect(() => saveShareIntent('k', 'n')).not.toThrow()
      expect(takeShareIntent()).toBeNull()
      expect(() => clearShareIntent()).not.toThrow()
    } finally {
      Object.defineProperty(window, 'localStorage', real)
    }
  })
})

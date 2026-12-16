import { describe, expect, it, vi } from 'vitest'
import { reconnectGrace, toolheadGrace } from '../planned-restart'

describe('the toolhead reconnect window', () => {
  it('ends after five seconds and never follows a socket reset', () => {
    vi.useFakeTimers()
    try {
      toolheadGrace(true)
      vi.advanceTimersByTime(1000)
      expect(reconnectGrace.active).toBe(true)
      vi.advanceTimersByTime(4000)
      expect(reconnectGrace.active).toBe(false)
      toolheadGrace(true)
      toolheadGrace(false)
      expect(reconnectGrace.active).toBe(false)
    } finally {
      toolheadGrace(false)
      vi.useRealTimers()
    }
  })
})

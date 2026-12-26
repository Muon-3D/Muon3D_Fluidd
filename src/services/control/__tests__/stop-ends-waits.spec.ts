import { afterEach, describe, expect, it, vi } from 'vitest'
import System from '@/views/System.vue'
import { dismissStop, sendStop, stopNotSent, useStopRoutes, type StopRoutes } from '../emergency-stop'

// KAN-13065: a shut down that waits for the hot end is ended by every press on the stop, however the press ends.

const { methods } = (System as unknown as { options: { methods: Record<string, (...args: any[]) => any> } }).options

afterEach(() => {
  dismissStop()
  useStopRoutes(null)
})

describe('a press on the stop ends a shut down that waits', () => {
  it.each([
    ['that stops the printer', () => {
      useStopRoutes({ connected: () => ({ id: null }), pagePrinter: () => undefined, ways: () => [{ send: async () => 'stopped' }] } as unknown as StopRoutes)
      return sendStop({ id: 'walnut', apiUrl: '', name: 'Walnut', store: null })
    }],
    ['that fails at once', () => sendStop(null)],
    ['that cannot be sent', () => stopNotSent('Walnut')]
  ])('by a press %s', async (_, press) => {
    const ctx: any = { coolingFor: { target: 't', name: 'Walnut' }, shutdownAsking: false, stopCount: 0, untrack: vi.fn(), sayShutdown: vi.fn() }
    ctx.onStopPressedHere = methods.onStopPressedHere.bind(ctx)
    methods.endWaitsOnStop.call(ctx)
    press()
    await Promise.resolve()
    ctx.stopPressOff()
    expect(ctx.coolingFor).toBeNull()
    expect(ctx.untrack).toHaveBeenCalledWith('shutdown')
    expect(ctx.stopCount).toBe(1)
  })
})

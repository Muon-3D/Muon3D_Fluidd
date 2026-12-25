import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dismissStop, markStopped, stopMarks, stopState, type StopTarget } from '../emergency-stop'
import { running } from '../stop-running'
import { afterStopsAndAnswers, leavePageAfterStops, pageLoads } from '../leave-page'

// KAN-13866: the one step before Control loads its page afresh, or leaves it, by itself.
const go = vi.fn()

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { dismissStop(); vi.clearAllMocks(); vi.useRealTimers() })

describe('the page goes only once no stop runs and its answer is off the page', () => {
  it('no stop: in the same call', () => {
    leavePageAfterStops(go)
    expect(go).toHaveBeenCalledOnce()
  })

  it.each(['sending', 'failed', 'stopped', 'none'] as const)('"%s" on the page: not before it is gone, then once', async (phase) => {
    stopState.phase = phase
    const left = leavePageAfterStops(go)
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(go).not.toHaveBeenCalled()
    dismissStop()
    await vi.advanceTimersByTimeAsync(250)
    expect(go).toHaveBeenCalledOnce()
    await expect(left).resolves.toBe(true)
  })

  it('another printer\'s stop still being sent, which the notice says nothing of: that holds it too', async () => {
    const press = {}
    running.add(press)
    leavePageAfterStops(go)
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(go).not.toHaveBeenCalled()
    running.delete(press)
    await vi.advanceTimersByTimeAsync(250)
    expect(go).toHaveBeenCalledOnce()
  })

  it('a card that says "NOT stopped", its notice long closed: that holds it until the printer is confirmed stopped', async () => {
    stopMarks.failed = { hazel: { id: 'h1', name: 'Hazel' } as StopTarget }
    leavePageAfterStops(go)
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(go).not.toHaveBeenCalled()
    markStopped('hazel')
    await vi.advanceTimersByTimeAsync(250)
    expect(go).toHaveBeenCalledOnce()
  })

  it('while a load of the page waits it is counted, for the toast that offers it; what is no such load is not', async () => {
    leavePageAfterStops(go)
    expect(pageLoads.waiting).toBe(0)
    stopState.phase = 'failed'
    leavePageAfterStops(go)
    afterStopsAndAnswers(go)
    expect(pageLoads.waiting).toBe(1)
    dismissStop()
    await vi.advanceTimersByTimeAsync(250)
    expect(pageLoads.waiting).toBe(0)
    expect(go).toHaveBeenCalledTimes(3)
  })

  it('no longer wanted: the page stays, whatever comes', async () => {
    stopState.phase = 'failed'
    let wanted = true
    const left = leavePageAfterStops(go, () => wanted)
    await vi.advanceTimersByTimeAsync(1000)
    wanted = false
    await vi.advanceTimersByTimeAsync(250)
    dismissStop()
    await expect(left).resolves.toBe(false)
    expect(go).not.toHaveBeenCalled()
  })
})

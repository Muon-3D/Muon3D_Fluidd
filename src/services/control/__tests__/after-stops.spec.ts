import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const stop = vi.hoisted(() => ({ stopRunning: vi.fn(() => false) }))
vi.mock('../emergency-stop', () => stop)

const { letGoAfterStops, stopsOver } = await import('../after-stops')

beforeEach(() => {
  vi.useFakeTimers()
  stop.stopRunning.mockReset().mockReturnValue(true)
})
afterEach(() => { vi.useRealTimers() })

describe('a connection is made afresh only once no stop runs (KAN-13413)', () => {
  const watch = (waiting: Promise<boolean>) => {
    const seen = { said: null as boolean | null }
    waiting.then(said => { seen.said = said }).catch(() => {})
    return seen
  }

  it('waits as long as a stop runs, then goes on', async () => {
    const seen = watch(stopsOver())
    await vi.advanceTimersByTimeAsync(6_000)
    expect(seen.said).toBeNull()
    stop.stopRunning.mockReturnValue(false)
    await vi.advanceTimersByTimeAsync(250)
    expect(seen.said).toBe(true)
  })

  it('ends when the connection is not wanted any more', async () => {
    let wanted = true
    const seen = watch(stopsOver(() => wanted))
    await vi.advanceTimersByTimeAsync(1_000)
    wanted = false
    await vi.advanceTimersByTimeAsync(250)
    expect(seen.said).toBe(false)
  })

  it('does not wait for ever', async () => {
    const seen = watch(stopsOver())
    await vi.advanceTimersByTimeAsync(61_000)
    expect(seen.said).toBe(false)
  })
})

describe('a connection is let go of only once no stop runs (KAN-13825)', () => {
  it('at once, in the same call, with no stop running', () => {
    stop.stopRunning.mockReturnValue(false)
    const letGo = vi.fn()
    letGoAfterStops(letGo).catch(() => {})
    expect(letGo).toHaveBeenCalledOnce()
  })

  it('once the stop is over', async () => {
    const letGo = vi.fn()
    const done = letGoAfterStops(letGo)
    await vi.advanceTimersByTimeAsync(6_000)
    expect(letGo).not.toHaveBeenCalled()
    stop.stopRunning.mockReturnValue(false)
    await vi.advanceTimersByTimeAsync(250)
    await expect(done).resolves.toBe(true)
    expect(letGo).toHaveBeenCalledOnce()
  })

  it('never once it is not wanted any more', async () => {
    const letGo = vi.fn()
    let wanted = true
    const done = letGoAfterStops(letGo, () => wanted)
    wanted = false
    await vi.advanceTimersByTimeAsync(250)
    await expect(done).resolves.toBe(false)
    expect(letGo).not.toHaveBeenCalled()
  })
})

describe('letting go has no time limit (KAN-13825)', () => {
  it('still waits long after an open would have given up, and lets go when the stop ends', async () => {
    const letGo = vi.fn()
    const done = letGoAfterStops(letGo)
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(letGo).not.toHaveBeenCalled()
    stop.stopRunning.mockReturnValue(false)
    await vi.advanceTimersByTimeAsync(250)
    await expect(done).resolves.toBe(true)
    expect(letGo).toHaveBeenCalledOnce()
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import sleep from '../sleep'

const consola = vi.hoisted(() => ({ debug: vi.fn(), warn: vi.fn(), error: vi.fn(), info: vi.fn() }))
vi.mock('consola', () => ({ default: consola }))

describe('sleep', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    consola.debug.mockClear()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('resolves null only once the time has passed', async () => {
    let settled = false
    const waiting = sleep(100).then(value => {
      settled = true
      return value
    })

    await vi.advanceTimersByTimeAsync(99)
    expect(settled).toBe(false)

    await vi.advanceTimersByTimeAsync(1)
    await expect(waiting).resolves.toBeNull()
    expect(settled).toBe(true)
  })

  it('resolves for a zero wait on the next tick', async () => {
    const waiting = sleep(0)
    await vi.advanceTimersByTimeAsync(0)
    await expect(waiting).resolves.toBeNull()
  })

  it('rejects with AbortError when the signal aborts during the wait', async () => {
    const controller = new AbortController()
    const waiting = sleep(1000, controller.signal)
    const rejection = expect(waiting).rejects.toThrowError(new Error('AbortError'))

    controller.abort()
    await rejection

    // The timer was cleared: time passing afterwards changes nothing.
    await vi.advanceTimersByTimeAsync(5000)
    await expect(waiting).rejects.toThrowError(new Error('AbortError'))
  })

  it('rejects rather than resolves when aborted, and takes no abort with no signal', async () => {
    const controller = new AbortController()
    const aborted = sleep(50, controller.signal)
    const plain = sleep(50)
    controller.abort()

    await expect(aborted).rejects.toThrow('AbortError')
    await vi.advanceTimersByTimeAsync(50)
    await expect(plain).resolves.toBeNull()
  })

  it('keeps separate waits on separate signals independent', async () => {
    const a = new AbortController()
    const b = new AbortController()
    const waitingA = sleep(100, a.signal)
    const waitingB = sleep(100, b.signal)

    a.abort()
    await expect(waitingA).rejects.toThrow('AbortError')

    await vi.advanceTimersByTimeAsync(100)
    await expect(waitingB).resolves.toBeNull()
    b.abort()
  })

  it('does not reject after it has already resolved', async () => {
    const controller = new AbortController()
    const waiting = sleep(10, controller.signal)
    await vi.advanceTimersByTimeAsync(10)
    await expect(waiting).resolves.toBeNull()

    controller.abort()
    await expect(waiting).resolves.toBeNull()
  })

  it('logs the wait it is starting', async () => {
    const waiting = sleep(25)
    expect(consola.debug).toHaveBeenCalledWith('[sleep] sleeping for 25...')
    await vi.advanceTimersByTimeAsync(25)
    await waiting
    expect(consola.debug).toHaveBeenCalledWith('[sleep] timed out')
  })
})

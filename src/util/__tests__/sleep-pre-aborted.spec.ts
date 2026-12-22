import { afterEach, expect, it, vi } from 'vitest'
import sleep from '../sleep'

afterEach(() => {
  vi.useRealTimers()
})

it('rejects without starting a timer if the signal is already aborted', async () => {
  vi.useFakeTimers()
  const controller = new AbortController()
  controller.abort()

  const result = sleep(100, controller.signal).catch(error => error)
  const scheduledTimers = vi.getTimerCount()
  await vi.advanceTimersByTimeAsync(100)

  expect(await result).toEqual(new Error('AbortError'))
  expect(scheduledTimers).toBe(0)
})

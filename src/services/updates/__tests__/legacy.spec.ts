import { afterEach, beforeEach, expect, it, vi } from 'vitest'

beforeEach(() => {
  vi.useFakeTimers()
  sessionStorage.clear()
})

afterEach(() => {
  vi.useRealTimers()
  sessionStorage.clear()
})

async function reload () {
  vi.resetModules()
  return import('../legacy')
}

it('reload preserves the original legacy deadline and clears confirmed or expired requests', async () => {
  const initial = await reload()
  initial.awaitLegacyStart('boxwood', '2')
  initial.awaitLegacyStart('hazel', null)
  const startedAt = Date.now()
  vi.clearAllTimers()
  vi.setSystemTime(startedAt + 60_000)
  const restored = await reload()
  expect(restored.legacyPending('boxwood', '2')).toBe(true)
  expect(restored.legacyPending('boxwood', '3')).toBe(false)
  restored.confirmLegacyStart('hazel', null)
  vi.advanceTimersByTime(29_999)
  expect(restored.legacyPending('boxwood', '2')).toBe(true)
  expect((await reload()).legacyPending('hazel', null)).toBe(false)
  vi.advanceTimersByTime(1)
  expect(restored.legacyPending('boxwood', '2')).toBe(false)
  expect(sessionStorage.length).toBe(0)
})

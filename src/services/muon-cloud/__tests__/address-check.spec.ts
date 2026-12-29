import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AddressChecks } from '../address-check'

// KAN-14835: Auto looks every second. A continuous failure must not restart the link every time.
beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

it('KAN-14835: coalesces failures and holds name retries for a minute from the answer', async () => {
  const send = vi.fn(async () => {
    await new Promise(resolve => setTimeout(resolve, 3000))
    return { result: 'asked' as const }
  })
  const checks = new AddressChecks(send)
  checks.failed('p', 'operator')
  checks.failed('P', 'operator')
  expect(checks.waiting('p')).toBe(true)
  expect(checks.waiting('other')).toBe(false)
  await vi.advanceTimersByTimeAsync(62999)
  expect(checks.waiting('p')).toBe(true)
  await vi.advanceTimersByTimeAsync(1)
  expect(checks.waiting('p')).toBe(false)
  await vi.advanceTimersByTimeAsync(300000)
  checks.failed('p', 'operator')
  expect(send).toHaveBeenCalledTimes(1)
})

// A role or console version without the check does not prevent ordinary local recovery.
it.each([403, 404])('KAN-14835: %i silently retires the check for this incident', async status => {
  const send = vi.fn().mockRejectedValue({ status })
  const checks = new AddressChecks(send)
  await checks.failed('p', 'operator')
  expect(checks.waiting('p')).toBe(false)
  await vi.advanceTimersByTimeAsync(300000)
  await checks.failed('p', 'operator')
  expect(send).toHaveBeenCalledTimes(1)
})

it('KAN-14835: not_now respects seconds, independent of the name trial', async () => {
  const send = vi.fn().mockResolvedValue({ result: 'not_now', retry_after: 311 })
  const checks = new AddressChecks(send)
  await checks.failed('p', 'operator')
  expect(checks.waiting('p')).toBe(false)
  await vi.advanceTimersByTimeAsync(310999)
  await checks.failed('p', 'operator')
  expect(send).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(1)
  await checks.failed('p', 'operator')
  expect(send).toHaveBeenCalledTimes(2)
})

// Even separate failures after a recovery share the printer's rolling allowance.
it('KAN-14835: two minutes apart, third only for operator, at most three per hour', async () => {
  const send = vi.fn().mockResolvedValue({ result: 'asked' })
  const checks = new AddressChecks(send)
  const recur = async (ms: number, role: 'viewer' | 'operator', count: number) => {
    await vi.advanceTimersByTimeAsync(ms)
    checks.answered('p')
    await checks.failed('p', role)
    expect(send).toHaveBeenCalledTimes(count)
  }
  await recur(0, 'viewer', 1)
  await recur(119999, 'viewer', 1)
  await recur(1, 'viewer', 2)
  await recur(120000, 'viewer', 2)
  await recur(1, 'operator', 3)
  await recur(120000, 'operator', 3)
  await recur(3240000, 'operator', 4)
})

import { expect, it, vi } from 'vitest'
import { guardedStart } from '../guard'

it.each([
  { m1_machine: { missing: { print: ['plate_absent'] } } },
  { m1_machine: { missing: { print: ['hotend_detecting'] } } },
  { m1_machine: { missing: { print: 'unknown' } } },
  { m1_machine: { gate: { action: 'print' } } },
  { m1_machine: { activity: 'busy' } },
  { idle_timeout: { state: 'Printing' } }
])('holds file, queue and retry starts on %j', async status => {
  const start = vi.fn()
  for (const startsQueue of [false, true, false]) {
    const result = await guardedStart({
      key: 'selected',
      startsQueue,
      start,
      read: async () => ({ status: { print_stats: { state: 'standby' }, ...status } }),
      readQueue: async () => ({ status: 404, body: {} })
    })
    expect(result.kind).toBe('held')
  }
  expect(start).not.toHaveBeenCalled()
})

it('accepts the all-null answer only from a printer without a parts report', async () => {
  const { partsReady } = await import('@/services/setup-anim/readiness')
  const status = { m1_machine: { missing: null, ready: null, activity: null, gate: null } }
  expect(partsReady(status, 'print')).toBe(true)
  expect(partsReady(status, 'print', true)).toBe(false)
})

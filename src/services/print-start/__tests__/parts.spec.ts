import { expect, it, vi } from 'vitest'
import { guardedStart } from '../guard'

it.each([
  { m1_machine: { missing: { print: ['plate_absent'] } } },
  { m1_machine: { missing: { print: ['hotend_detecting', 'toolhead_disconnected'] } } },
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

// REASONS in m1_machine.py, 47cb4cb4. column_unknown is a lever between bands.
// There is no separate nozzle, hot-end presence or plate-side code in this image.
const fitted = ['column_absent', 'column_unlocked', 'column_unknown', 'plate_absent', 'toolhead_disconnected']
const printerChecks = [
  'column_reading', 'plate_unknown', 'hotend_detecting', 'hotend_failed', 'load_cell_fault',
  'filament_absent', 'filament_not_grabbed', 'bed_power_starting', 'bed_power_inhibited', 'bed_power_fault', 'fan_fault'
]

it('M6 assigns each shipped reason to exactly one list', async () => {
  const { STEP_OF, PRINTER_CHECKS } = await import('@/services/setup-anim/parts')
  const keys = [...Object.keys(STEP_OF), ...Object.keys(PRINTER_CHECKS)]
  expect(keys.sort()).toEqual([...fitted, ...printerChecks].sort())
  expect(new Set(keys).size).toBe(16)
  expect(Object.keys(STEP_OF).sort()).toEqual([...fitted].sort())
})

async function attempt (m1_machine: unknown, startsQueue: boolean) {
  const start = vi.fn()
  const result = await guardedStart({
    key: 'selected',
    startsQueue,
    start,
    read: async () => ({ status: { print_stats: { state: 'standby' }, m1_machine } }),
    readQueue: async () => ({ status: 404, body: {} })
  })
  if (result.kind === 'sent') await result.done
  return { start, result }
}

it.each([...printerChecks, 'another_printer_check'])('M6 leaves %s to the printer even with ready.print false', async reason => {
  for (const queue of [true, false]) {
    const { start, result } = await attempt({ missing: { print: [reason] }, ready: { print: false } }, queue)
    expect(result.kind).toBe('sent')
    expect(start).toHaveBeenCalledOnce()
  }
})

it.each(fitted)('M6 holds a fresh %s even among other reasons and names the part', async reason => {
  for (const queue of [true, false]) {
    const { start, result } = await attempt({ missing: { print: ['filament_absent', reason] }, ready: { print: false } }, queue)
    expect(result).toMatchObject({ kind: 'held', message: expect.stringMatching(/plate|spine|lever|column|toolhead/i) })
    expect(start).not.toHaveBeenCalled()
  }
})

it.each([{ activity: 'idle' }, { missing: {} }, { missing: { home_z: ['plate_absent'] } }])('M3 checks file and queue without inventing missing.print on %j', async machine => {
  for (const queue of [true, false]) {
    const { start, result } = await attempt(machine, queue)
    expect(result.kind).toBe('sent')
    expect(start).toHaveBeenCalledOnce()
  }
})

import { afterEach, describe, expect, it, vi } from 'vitest'
import { BUSY_LINE, clearPending, holdPrintStart, holdQueueStart, partsGate } from '../gate'
import { EventBus } from '@/eventBus'
import { printBlock } from '../print-block'

const store = (m1: Record<string, unknown> | undefined, state = 'ready') => ({
  state: { printer: { printer: m1 ? { m1_machine: m1 } : {} } },
  getters: { 'printer/getPrinterState': state }
})

describe('a print start (KAN-13018)', () => {
  afterEach(() => { clearPending(); vi.restoreAllMocks() })

  it('is not sent with a part missing: the pop-up gets it, to be pressed later', () => {
    const start = vi.fn()
    expect(holdPrintStart(store({ missing: { print: ['plate_absent'] }, gate: null }), start)).toBe(true)
    expect(partsGate.pending?.action).toBe('print')
    expect(start).not.toHaveBeenCalled()
  })

  it.each([['printing'], ['paused'], ['busy']])('is not sent to a printer that is %s', state => {
    const said = vi.spyOn(EventBus, '$emit')
    expect(holdPrintStart(store(undefined, state), vi.fn())).toBe(true)
    expect(said).toHaveBeenCalledWith(BUSY_LINE, { type: 'warning' })
  })

  it('is not sent while a print is already held', () => {
    expect(holdPrintStart(store({ missing: {}, gate: { action: 'print' } }), vi.fn())).toBe(true)
  })

  it('goes on an idle printer with nothing missing, and on one that says nothing about parts', () => {
    expect(holdPrintStart(store({ missing: { print: [] }, gate: null }), vi.fn())).toBe(false)
    expect(holdPrintStart(store(undefined), vi.fn())).toBe(false)
  })
})

describe('the queue (KAN-13018)', () => {
  it('may be set going behind a print, but not on an idle printer with a part missing', () => {
    const missing = { missing: { print: ['plate_absent'] }, gate: null }
    expect(holdQueueStart(store(missing, 'printing'), vi.fn())).toBe(false)
    expect(holdQueueStart(store(missing), vi.fn())).toBe(true)
    clearPending()
  })
})

describe('what a start is held on (KAN-13018)', () => {
  const block = (m1: Record<string, unknown>, state?: string) => printBlock({ m1_machine: m1 }, state)

  it('everything the printer lists, filament and faults included, but not what it is only checking', () => {
    expect(block({ missing: { print: ['filament_absent'] } })).toBe('Not started. Load filament.')
    expect(block({ missing: { print: ['fan_fault', 'plate_absent'] } })).toBe('Not started. The hot-end fan has a fault. Fit the build plate.')
    expect(block({ missing: { print: ['column_reading', 'plate_unknown'] } })).toBeNull()
  })

  it('a printer that is homing or loading after a cancelled print', () => {
    expect(block({ missing: { print: [] }, activity: 'busy' }, 'cancelled')).toBe(BUSY_LINE)
    expect(block({ missing: { print: [] }, activity: 'idle' }, 'cancelled')).toBeNull()
  })

  it('the start itself, with only filament missing', () => {
    const start = vi.fn()
    expect(holdPrintStart(store({ missing: { print: ['filament_absent'] }, gate: null }), start)).toBe(true)
    expect(start).not.toHaveBeenCalled()
  })
})

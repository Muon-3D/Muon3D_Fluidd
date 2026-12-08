import { describe, expect, it } from 'vitest'
import PrinterStatusMixin from '../printer-status'
import StateMixin from '../state'

type Comp = Record<string, { get: (this: unknown) => unknown }>
const status = (PrinterStatusMixin as unknown as { options: { computed: Comp } }).options.computed
const state = (StateMixin as unknown as { options: { computed: Comp } }).options.computed

const ctx = (printerState: string) => ({ printerState })

describe('KAN-9227: busy is not printing', () => {
  it('busy is busy, not printing and not a running job', () => {
    const c = ctx('busy') as Record<string, unknown>
    c.printerPrinting = state.printerPrinting.get.call(c)
    c.printerPaused = state.printerPaused.get.call(c)
    expect(c.printerPrinting).toBe(false)
    expect(c.printerPaused).toBe(false)
    expect(state.printerBusyOnly.get.call(c)).toBe(true)
    expect(state.printerBusy.get.call(c)).toBe(true)
    expect(state.printerJobRunning.get.call(c)).toBe(false)
  })

  it('printing and paused are running jobs, not busy-only', () => {
    for (const s of ['printing', 'paused']) {
      const c = ctx(s) as Record<string, unknown>
      c.printerPrinting = state.printerPrinting.get.call(c)
      c.printerPaused = state.printerPaused.get.call(c)
      expect(state.printerBusyOnly.get.call(c)).toBe(false)
      expect(state.printerJobRunning.get.call(c)).toBe(true)
    }
  })

  it('the pill tone for busy differs from printing', () => {
    const base = { socketConnected: true, klippyReady: true }
    expect(status.statusTone.get.call({ ...base, printerState: 'printing' })).toBe('active')
    expect(status.statusTone.get.call({ ...base, printerState: 'busy' })).toBe('warn')
  })

  it('status text for busy has no print progress', () => {
    const text = status.statusText.get.call({ socketConnected: true, klippyReady: true, printerState: 'busy', printerPrinting: false, printProgress: 0 })
    expect(text).toBe('Busy')
  })
})

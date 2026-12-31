import { afterEach, describe, expect, it, vi } from 'vitest'
import PrinterEntries from '@/mixins/printer-entries'
import { noteFoundNew, printerIsReady } from '@/services/muon-setup/waiting'

/** A saved printer that said lately that it is new, and reports work now: opening it opens its own page, never its set-up. */
const AT = 'http://192.168.1.20'
const entry = (health: string) => ({ health, section: 'local', saved: [{ apiUrl: AT, endpointId: '' }] })
const open = (health: string) => {
  const context = { openCloudEntry: vi.fn(), openLocalEntry: vi.fn(), openFoundEntry: vi.fn() }
  noteFoundNew(AT, '8a7f')
  ;(PrinterEntries as any).options.methods.openEntry.call(context, entry(health))
  return context.openLocalEntry
}

afterEach(() => { printerIsReady(AT) })

describe('opening a printer that is at work', () => {
  it.each(['printing', 'paused', 'error'])('%s: its normal page', health => {
    expect(open(health)).toHaveBeenCalledTimes(1)
  })

  it('new and doing nothing: its set-up', () => {
    expect(open('online')).not.toHaveBeenCalled()
  })
})

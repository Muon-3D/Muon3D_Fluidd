import { describe, expect, it, vi } from 'vitest'
import PrinterEntriesMixin from '@/mixins/printer-entries'
import { noteAllPrinters } from '@/services/printer-pages/generation'

const { run } = (PrinterEntriesMixin as unknown as { options: { methods: Pick<PrinterEntriesMixin, 'run'> } }).options.methods

/** An open still under way, started from a list. */
function opening () {
  const page = { busyKey: null, chainWanted: null, routeProblem: null, refusedKey: null, openingRoute: null, afterOpen: vi.fn() }
  let finish!: (opened: boolean) => void
  const done = run.call(page as unknown as PrinterEntriesMixin, 'hazel', () => new Promise<boolean>(resolve => { finish = resolve }))
  return { page, done, finish }
}

describe('All printers while a printer is still opening (KAN-13863)', () => {
  it('goes to the printer when the person stayed', async () => {
    const { page, done, finish } = opening()
    finish(true)
    await expect(done).resolves.toBe(true)
    expect(page.afterOpen).toHaveBeenCalledOnce()
  })

  it('stays where the person went, and the open still finishes', async () => {
    const { page, done, finish } = opening()
    noteAllPrinters()
    finish(true)
    await expect(done).resolves.toBe(true)
    expect(page.afterOpen).not.toHaveBeenCalled()
  })
})

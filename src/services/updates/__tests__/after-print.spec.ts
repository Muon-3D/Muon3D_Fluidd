import { actions as socketActions } from '@/store/socket/actions'
import { mutations as printerMutations } from '@/store/printer/mutations'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { announceAccount } from '@/services/muon-cloud/account-events'
import { AFTER_PRINT_SOON_MS, accountKey, afterPrint, afterPrintDue, cancelAfterPrint, heatOf, loadAfterPrint, noteAfterPrint, otaComponent, queueAfterPrint } from '../after-print'

const READY = { update_available: true, current_version: '0.9.3', target_version: '0.9.4' }
const Q = { from: '0.9.3', to: '0.9.4', file: 'M1_bracket.gcode', at: 1000, account: 'signed-out' }

describe('install after this print', () => {
  beforeEach(() => {
    localStorage.clear()
    afterPrint.printer = ''
    afterPrint.queued = null
  })

  it('waits while the print runs or is paused, installs when it finished, and asks after anything else', () => {
    expect(afterPrintDue(Q, 'printing', READY, 2000)).toBe('wait')
    expect(afterPrintDue(Q, 'paused', READY, 2000)).toBe('wait')
    expect(afterPrintDue(Q, 'complete', READY, 2000)).toBe('install')
    expect(afterPrintDue(Q, 'ready', READY, 2000, { job: 'complete', file: Q.file })).toBe('install')
    for (const state of ['cancelled', 'error', 'standby', 'ready', 'idle']) expect(afterPrintDue(Q, state, READY, 2000)).toBe('ask')
  })

  it('is dropped, never sent, when it no longer applies', () => {
    expect(afterPrintDue(Q, 'complete', { ...READY, update_available: false }, 2000)).toBe('drop')
    expect(afterPrintDue(Q, 'complete', { ...READY, current_version: '0.9.4' }, 2000)).toBe('drop')
  })

  it('a print that failed a minute after queueing installs nothing until idle and cold, and then asks', () => {
    const later = Q.at + 60_000
    expect(afterPrintDue(Q, 'busy', READY, later, { job: 'error' })).toBe('wait')
    expect(afterPrintDue(Q, 'idle', READY, later, { job: 'error', hot: true })).toBe('wait')
    expect(afterPrintDue(Q, 'idle', READY, later, { job: 'error' })).toBe('ask')
    expect(afterPrintDue(Q, 'loading', READY, later)).toBe('wait')
  })

  it('asks when another file was the one that finished, or something failed first', () => {
    expect(afterPrintDue(Q, 'ready', READY, 2000, { job: 'complete', file: 'other.gcode' })).toBe('ask')
    expect(afterPrintDue({ ...Q, ask: true }, 'ready', READY, 2000, { job: 'complete' })).toBe('ask')
  })

  describe('the yes counts for that print and that version', () => {
    const rest = { job: 'complete', idle: 'Ready', heating: false }
    /** Queued, its print seen to finish at 10 000 with the printer at rest, then whatever `then` shows. */
    function after (...then: Array<Partial<typeof rest>>) {
      queueAfterPrint('boxwood', Q)
      const queued = afterPrint.queued!
      noteAfterPrint(queued, rest, 10_000)
      for (const seen of then) noteAfterPrint(queued, { ...rest, ...seen }, 11_000)
      return queued
    }
    const due = (queued: any, now = 20_000, status = READY) => afterPrintDue(queued, 'ready', status, now, { job: 'complete', file: Q.file, idle: 'Ready' })

    it('finished, then idle and cold within two hours: it installs', () => {
      expect(due(after(), 10_000 + AFTER_PRINT_SOON_MS)).toBe('install')
    })

    it('asks after more than two hours since the print ended', () => {
      expect(due(after(), 10_001 + AFTER_PRINT_SOON_MS)).toBe('ask')
    })

    it('asks after another print, homing or a macro, or heating in between', () => {
      expect(due(after({ job: 'printing', idle: 'Printing' }, {}))).toBe('ask')
      expect(due(after({ idle: 'Printing' }, {}))).toBe('ask')
      expect(due(after({ heating: true }, {}))).toBe('ask')
    })

    it('the print\'s own last moves are not something in between', () => {
      queueAfterPrint('boxwood', Q)
      const queued = afterPrint.queued!
      noteAfterPrint(queued, { job: 'complete', idle: 'Printing', heating: true }, 10_000)
      noteAfterPrint(queued, rest, 11_000)
      expect(due(queued)).toBe('install')
    })

    it('asks when the version on offer is another one', () => {
      expect(due(after(), 20_000, { ...READY, target_version: '0.9.5' })).toBe('ask')
    })

    it('asks when the print failed or was cancelled', () => {
      for (const job of ['error', 'cancelled']) {
        queueAfterPrint('boxwood', Q)
        noteAfterPrint(afterPrint.queued!, { ...rest, job }, 10_000)
        expect(afterPrintDue(afterPrint.queued, 'ready', READY, 20_000, { job: 'standby' })).toBe('ask')
      }
    })

    it('after a cancelled print, a macro with cold heaters is work: nothing is asked until it ends', () => {
      expect(afterPrintDue(Q, 'cancelled', READY, 2000, { job: 'cancelled', idle: 'Printing' })).toBe('wait')
      expect(afterPrintDue(Q, 'cancelled', READY, 2000, { job: 'cancelled', idle: 'Ready' })).toBe('ask')
    })
  })

  it('waits when nothing is known yet, and does nothing with nothing queued', () => {
    expect(afterPrintDue(Q, 'complete', null, 2000)).toBe('wait')
    expect(afterPrintDue(null, 'complete', READY, 2000)).toBe('wait')
  })

  it('is kept per printer across a reload, and cancel forgets it', () => {
    queueAfterPrint('boxwood', Q)
    afterPrint.printer = ''
    afterPrint.queued = null
    expect(loadAfterPrint('boxwood')).toEqual(Q)
    expect(loadAfterPrint('hazel')).toBeNull()
    loadAfterPrint('boxwood')
    cancelAfterPrint()
    afterPrint.printer = ''
    expect(loadAfterPrint('boxwood')).toBeNull()
  })

  it('names the updater component of type ota', () => {
    expect(otaComponent({ klipper: { configured_type: 'git_repo' }, muonos: { configured_type: 'ota' } })).toBe('muonos')
    expect(otaComponent(null)).toBe('MuonOS')
  })

  describe('KAN-13070 review', () => {
    const JACK = { signedIn: true, id: 'acct-jack', name: 'Jack' }
    const SIGNED_OUT = { signedIn: false, id: null, name: null }
    beforeEach(() => announceAccount(SIGNED_OUT))

    it('records who asked, and is dropped for anyone else', () => {
      announceAccount(JACK)
      expect(accountKey()).toBe('acct-jack')
      queueAfterPrint('boxwood', { ...Q, account: undefined })
      expect(afterPrint.queued?.account).toBe('acct-jack')
      afterPrint.printer = ''
      expect(loadAfterPrint('boxwood')?.account).toBe('acct-jack')
      afterPrint.printer = ''
      announceAccount(SIGNED_OUT)
      expect(loadAfterPrint('boxwood')).toBeNull()
      expect(localStorage.getItem('muon3d.update.after.boxwood')).toBeNull()
      expect(afterPrintDue({ ...Q, account: 'acct-jack' }, 'complete', READY, 2000)).toBe('drop')
    })

    it('a queue from before queues named their owner is dropped', () => {
      localStorage.setItem('muon3d.update.after.boxwood', JSON.stringify({ from: '0.9.3', to: '0.9.4', file: null, at: 1000 }))
      expect(loadAfterPrint('boxwood')).toBeNull()
    })

    it('how long the finished print took decides nothing', () => {
      expect(afterPrintDue(Q, 'complete', READY, Q.at + 6 * 60 * 60 * 1000)).toBe('install')
    })

    it('asks first when it was found again on opening a page, not when it was made in this one', () => {
      queueAfterPrint('boxwood', Q)
      expect(afterPrintDue(afterPrint.queued, 'complete', READY, 2000)).toBe('install')
      afterPrint.printer = ''
      afterPrint.queued = null
      const found = loadAfterPrint('boxwood')
      expect(afterPrintDue(found, 'complete', READY, 2000)).toBe('ask')
    })

    it('waits while the nozzle is hot, even when it would ask', () => {
      expect(afterPrintDue(Q, 'complete', READY, 2000, { hot: true })).toBe('wait')
      expect(afterPrintDue(Q, 'cancelled', READY, 2000, { hot: true })).toBe('wait')
      expect(afterPrintDue(Q, 'printing', READY, 2000, { hot: true })).toBe('wait')
    })
  })
})

describe('readings from before the connection dropped', () => {
  const cold = { heaters: { available_heaters: ['extruder'] }, extruder: { temperature: 24, target: 0 } }
  it('are not known until the first full state is there again', () => {
    expect(heatOf(cold)).toBe('cold')
    expect(heatOf({ ...cold, readingsStale: true })).toBe('unknown')
  })

  it('are marked by the dropped connection and by Klipper going', async () => {
    const state = { printer: {} as Record<string, unknown> }
    for (const name of ['onSocketClose', 'notifyKlippyDisconnected', 'notifyKlippyShutdown'] as const) {
      state.printer = {}
      const commit = vi.fn((type: string, payload: boolean) => {
        if (type === 'printer/setReadingsStale') printerMutations.setReadingsStale(state as never, payload)
      })
      await (socketActions[name] as (context: unknown, event?: unknown) => Promise<void>)({ commit, dispatch: vi.fn() }, { wasClean: false })
      expect(state.printer.readingsStale, name).toBe(true)
    }
  })
})

// A queue restored from before the version was known must not bypass the refusal.
it('KAN-14760: an affected installed version cannot start a queued update', () => {
  // KAN-14835: the installed timestamp decides, even within the day of the fix.
  for (const current_version of ['20261222154140-fcf0151', '20261223123000-abcdef0', '20261224000000-aaaaaaa', '20261224012019-abcdef0']) {
    expect(afterPrintDue(Q, 'complete', { ...READY, current_version }, 2000)).toBe('drop')
  }
  expect(afterPrintDue(Q, 'complete', { ...READY, current_version: null }, 2000)).toBe('install')
})

// KAN-14835: the first fixed build must be allowed through with a matching queue.
it('KAN-14835: the fixed build can install after a print', () => {
  const from = '20261224012020-9eab958'
  expect(afterPrintDue({ ...Q, from }, 'complete', { ...READY, current_version: from }, 2000)).toBe('install')
})

// KAN-14835: Try anyway applies only to the update the person saw.
it('KAN-14835: a queued exception follows neither a different build nor a different target', () => {
  const from = '20261222154140-fcf0151'
  const queue = { ...Q, from, triedAnyway: true }
  const status = { ...READY, current_version: from }
  expect(afterPrintDue(queue, 'complete', status, 2000)).toBe('install')
  expect(afterPrintDue(queue, 'complete', { ...status, current_version: '20261221154140-abcdef0' }, 2000)).toBe('drop')
  expect(afterPrintDue(queue, 'complete', { ...status, target_version: '3' }, 2000)).toBe('drop')
})

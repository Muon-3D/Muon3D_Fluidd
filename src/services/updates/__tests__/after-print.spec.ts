import { beforeEach, describe, expect, it } from 'vitest'
import { announceAccount } from '@/services/muon-cloud/account-events'
import { AFTER_PRINT_ASK_MS, AFTER_PRINT_MAX_MS, accountKey, afterPrint, afterPrintDue, cancelAfterPrint, loadAfterPrint, otaComponent, queueAfterPrint } from '../after-print'

const READY = { update_available: true, current_version: '0.9.3', target_version: '0.9.4' }
const Q = { from: '0.9.3', to: '0.9.4', file: 'M1_bracket.gcode', at: 1000, account: 'signed-out' }

describe('install after this print', () => {
  beforeEach(() => {
    localStorage.clear()
    afterPrint.printer = ''
    afterPrint.queued = null
  })

  it('waits while the print runs or is paused, and installs once it is over', () => {
    expect(afterPrintDue(Q, 'printing', READY, 2000)).toBe('wait')
    expect(afterPrintDue(Q, 'paused', READY, 2000)).toBe('wait')
    for (const state of ['complete', 'cancelled', 'standby', 'ready']) expect(afterPrintDue(Q, state, READY, 2000)).toBe('install')
  })

  it('is dropped, never sent, when it no longer applies', () => {
    expect(afterPrintDue(Q, 'complete', { ...READY, target_version: '0.9.5' }, 2000)).toBe('drop')
    expect(afterPrintDue(Q, 'complete', { ...READY, update_available: false }, 2000)).toBe('drop')
    expect(afterPrintDue(Q, 'complete', { ...READY, current_version: '0.9.4' }, 2000)).toBe('drop')
    expect(afterPrintDue(Q, 'error', READY, 2000)).toBe('drop')
    expect(afterPrintDue(Q, 'printing', READY, Q.at + AFTER_PRINT_MAX_MS + 1)).toBe('drop')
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

    it('asks first when it is older than 15 minutes, and sends at once when it is new', () => {
      expect(afterPrintDue(Q, 'complete', READY, Q.at + AFTER_PRINT_ASK_MS - 1)).toBe('install')
      expect(afterPrintDue(Q, 'complete', READY, Q.at + AFTER_PRINT_ASK_MS + 1)).toBe('ask')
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
      expect(afterPrintDue(Q, 'complete', READY, Q.at + AFTER_PRINT_ASK_MS + 1, { hot: true })).toBe('wait')
      expect(afterPrintDue(Q, 'printing', READY, 2000, { hot: true })).toBe('wait')
    })
  })
})

import { shallowMount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import CertExpiredBanner from '../CertExpiredBanner.vue'
import { cloudState } from '@/services/muon-cloud/state'
import { certLine } from '@/services/muon-cloud/cert-line'

const EXPIRED = 'Secure local connections are off: this printer\'s certificate has expired. Connect the printer to the internet to renew it.'
const NONE = 'Secure local connections are off until this printer has been online once.'

function printer (cert: unknown, online: boolean, extra: Record<string, unknown> = {}) {
  return { id: 'p1', online, last_seen: 0, ...(cert === undefined ? {} : { cert }), ...extra } as any
}
const states = ['none', 'valid', 'due', 'expired', 'waiting'] as const

describe('certLine', () => {
  for (const state of states) {
    for (const online of [true, false]) {
      it(`${state}, ${online ? 'online' : 'offline'}`, () => {
        const want = online ? null : state === 'expired' ? EXPIRED : state === 'none' ? NONE : null
        expect(certLine(printer({ state, not_after: null }, online))).toBe(want)
      })
    }
  }
  it('is hidden for a null cert, a missing cert and no printer', () => {
    expect(certLine(printer(null, false))).toBeNull()
    expect(certLine(printer(undefined, false))).toBeNull()
    expect(certLine(undefined)).toBeNull()
  })
  it('waits out a printer the console saw in the last two minutes', () => {
    const now = 1_000_000_000_000
    expect(certLine(printer({ state: 'expired', not_after: null }, false, { last_seen: now / 1000 - 30 }), now)).toBeNull()
    expect(certLine(printer({ state: 'expired', not_after: null }, false, { last_seen: now / 1000 - 600 }), now)).toBe(EXPIRED)
  })
})

describe('CertExpiredBanner', () => {
  beforeEach(() => { cloudState.activePrinterId = 'p1' })
  afterEach(() => { cloudState.printers = []; cloudState.activePrinterId = null })

  function mount () {
    return shallowMount(CertExpiredBanner as any, { stubs: { 'frame-icon': true } })
  }

  it('shows the expired words for the active printer while offline', () => {
    cloudState.printers = [printer({ state: 'expired', not_after: '2026-12-01' }, false)]
    expect(mount().find('[data-tid="cert-line"]').text()).toBe(EXPIRED)
  })
  it('shows the never-online words', () => {
    cloudState.printers = [printer({ state: 'none', not_after: null }, false)]
    expect(mount().find('[data-tid="cert-line"]').text()).toBe(NONE)
  })
  it('is hidden online, with a null cert, and for another printer', () => {
    cloudState.printers = [printer({ state: 'expired', not_after: null }, true)]
    expect(mount().find('[data-tid="cert-line"]').exists()).toBe(false)
    cloudState.printers = [printer(null, false)]
    expect(mount().find('[data-tid="cert-line"]').exists()).toBe(false)
    cloudState.printers = [printer({ state: 'expired', not_after: null }, false, { id: 'other' })]
    expect(mount().find('[data-tid="cert-line"]').exists()).toBe(false)
  })
})

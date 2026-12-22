import { describe, expect, it } from 'vitest'
import { endsSession } from '@/services/account/client'

const rekeyed = { ok: true, session: { access_token: 'new-access', refresh_token: 'new-refresh' } }

describe('endsSession', () => {
  it('is true for signed_out, and for an answer with no session', () => {
    expect(endsSession({ ok: true, signed_out: true })).toBe(true)
    expect(endsSession({ ok: true })).toBe(true)
    expect(endsSession({ ok: true, session: null })).toBe(true)
  })
  it('is false for an answer that still carries the re-keyed session (old console)', () => {
    expect(endsSession(rekeyed)).toBe(false)
  })
})

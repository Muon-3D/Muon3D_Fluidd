import { apiFetch, ApiProblem, session } from './api'
import { forgetPasskey } from './passkey-hint'
import type { AccountMe } from './account-me'

const noticeKey = 'muon.accounts.view-changed'
let active: AccountView | undefined

function unavailable () {
  return new ApiProblem({
    status: 409,
    code: 'account_changed',
    title: 'Reload the page to confirm your account.',
    detail: '',
    request_id: null,
    retryAfterS: null,
    ext: {}
  })
}

/** The first profile loaded by this shell stays its reference until unmount. */
class AccountView {
  private id?: string
  private verified?: string
  private pending?: { bearer: string, profile: Promise<AccountMe> }
  private leaving = false
  private signingOut = false

  forgetPasskey () {
    forgetPasskey(this.id)
  }

  noteSignOutRequest () {
    this.signingOut = true
    if (this.leaving) this.rememberChange()
  }

  private rememberChange () {
    try { session()?.setItem(noticeKey, this.signingOut ? 'sign-out' : '1') } catch { /* Storage is optional. */ }
  }

  close () {
    if (active === this) active = undefined
    this.verified = undefined
    this.pending = undefined
  }

  get open () {
    return this === active && !this.leaving
  }

  assertOpen () {
    if (!this.open) throw unavailable()
  }

  async check (bearer: string, action: 'profile' | 'write' | 'read') {
    this.assertOpen()
    if (action === 'write' && !this.id) throw unavailable()
    if (action === 'read' && this.verified === bearer) return
    // Initial reads and requests sharing a renewal can share the profile lookup.
    if (this.pending?.bearer !== bearer) {
      const profile = apiFetch<AccountMe>('/v1/me', { bearer, cache: 'no-store' })
      this.pending = { bearer, profile }
    }
    const pending = this.pending
    try {
      const me = await pending.profile
      this.assertOpen()
      const id = me?.account?.id
      if (typeof id !== 'string' || !id.trim()) throw unavailable()
      if (this.id && this.id !== id) {
        this.leaving = true
        this.forgetPasskey() // The account shown is signed out here.
        this.rememberChange()
        window.location.reload()
        throw unavailable()
      }
      this.id = id
      this.verified = bearer
      return me
    } finally {
      if (this.pending === pending) this.pending = undefined
    }
  }

  headers (bearer: string) {
    this.assertOpen()
    if (!this.id || this.verified !== bearer) throw unavailable()
    return { 'X-Muon-Account': this.id }
  }
}

export function startAccountView () {
  active = new AccountView()
  return active
}

export function accountView () {
  return active
}

export function requireAccountView () {
  if (!active) throw unavailable()
  active.assertOpen()
  return active
}

export function takeAccountChange () {
  try {
    const reason = session()?.getItem(noticeKey)
    if (reason !== '1' && reason !== 'sign-out') return false
    session()?.removeItem(noticeKey)
    return reason
  } catch {
    return false
  }
}

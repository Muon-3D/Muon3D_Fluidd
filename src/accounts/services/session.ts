import { accountView } from './shown-account'
import { forgetPasskeys, rememberPasskey } from './passkey-hint'
import type { Route } from 'vue-router'
import { ApiOffline, ApiProblem, apiFetch, ACCOUNTS_CLIENT_ID, clearTokensNow } from './api'
import type { ProviderId } from './providers'

export type SignInMethod = 'password' | 'passkey' | 'link' | ProviderId | 'provider'

export interface SignInSession {
  token: string
  account: { id?: string, name: string, email: string }
}

interface PendingSession extends SignInSession {
  method: SignInMethod
}

interface HandoffOptions {
  next: string
  go: (url: string) => void
  active?: () => boolean
}

interface FinishOptions extends HandoffOptions {
  verify: () => void
  offer?: (round: 1 | 2) => Promise<void>
  stepUp: boolean
}

let pending: PendingSession | null = null
window.addEventListener('pagehide', clearPendingSession)

export function clearPendingSession () {
  pending = null
}

export function getPendingSession () {
  return pending
}

/** Sign-up keeps the new session in page memory only, exactly as finishSignIn does. */
export function keepPendingSession (session: SignInSession, method: SignInMethod) {
  const { id, email, name } = session.account
  pending = { token: session.token, account: { id, email, name }, method }
  return pending
}

export function signInSessionRequest (session: SignInSession) {
  const id = session.account?.id
  return { bearer: session.token, headers: id ? { 'X-Muon-Account': id } : undefined }
}

export function updatePendingEmail (email: string) {
  if (pending) pending.account.email = email
}

function isActive (session: PendingSession, options: HandoffOptions) {
  if (pending !== session) return false
  if (options.active?.() !== false) return true
  clearPendingSession()
  return false
}

// How long `/` waits to hear whether the browser is signed in before it just shows sign-in.
const HOME_CHECK_MS = 2000

/** Signed in or not, found out the way the account pages do. False on a refusal, a failure or no answer in time. */
async function signedIn (): Promise<boolean> {
  let timer: number | undefined
  const late = new Promise<boolean>(resolve => { timer = window.setTimeout(resolve, HOME_CHECK_MS, false) })
  const check = import('./oauth')
    .then(oauth => oauth.withAccountToken(bearer => apiFetch('/v1/me', { bearer })))
    .then(() => true, () => false)
  try {
    return await Promise.race([check, late])
  } finally {
    window.clearTimeout(timer)
  }
}

/**
 * KAN-12597: where `/` goes. The account for a signed-in person, sign-in for anyone else. A `return` or `client` belongs
 * to a sign-in, so sign-in gets it, unchecked.
 */
export async function home (query: Route['query']) {
  return !query.return && !query.client && await signedIn() ? '/account' : '/signin'
}

export function isStaffSuspended (error: unknown): boolean {
  return error instanceof ApiProblem && error.status === 403 && error.ext.staff_suspended === true
}

export function handoffEnded (error: unknown): boolean {
  return error instanceof ApiProblem && (error.status === 401 || (error.status === 403 && !error.ext.staff_suspended))
}

export async function retryHandoff (options: HandoffOptions) {
  const session = pending
  if (!session || !isActive(session, options)) return false
  try {
    const oauth = await import('./oauth')
    const { code } = await apiFetch<{ code: string }>('/v1/handoff', { method: 'POST', bearer: session.token })
    if (!isActive(session, options)) return false
    clearPendingSession()
    // A new sign-in is a new person until the console says otherwise: the old account's tokens must not outlive it.
    oauth.clearAccountTokens()
    options.go('/handoff?code=' + encodeURIComponent(code) + '&next=' + encodeURIComponent(options.next))
    return true
  } catch (error) {
    if (!isActive(session, options)) return false
    if (isStaffSuspended(error)) clearPendingSession()
    throw error
  }
}

export async function finishSignIn (session: SignInSession, method: SignInMethod, options: FinishOptions) {
  const current = keepPendingSession(session, method)
  const { token: bearer } = current
  const profile = await apiFetch<{ email_verified?: boolean, account?: { id?: string } }>('/v1/me', { bearer }).catch(error => {
    if (isStaffSuspended(error) && isActive(current, options)) {
      clearPendingSession()
      throw error
    }
    return null
  })
  if (!isActive(current, options)) return 'interrupted'
  current.account.id ??= profile?.account?.id
  if (method === 'passkey') rememberPasskey(current.account.id)
  if (profile?.email_verified === false) {
    options.verify()
    return 'verify'
  }

  if (method !== 'passkey' && !options.stepUp) {
    try {
      const policy = await apiFetch<{ show: boolean, round: 1 | 2 | null }>('/v1/me/passkey-prompt', { bearer })
      // The offer hook is supplied by the passkey screens when they are registered.
      if (policy.show && policy.round && options.offer && isActive(current, options) &&
          await window.PublicKeyCredential?.isUserVerifyingPlatformAuthenticatorAvailable?.() &&
          isActive(current, options)) await options.offer(policy.round)
    } catch (error) {
      if (isStaffSuspended(error) && isActive(current, options)) {
        clearPendingSession()
        throw error
      }
    }
  }

  if (!isActive(current, options)) return 'interrupted'
  return await retryHandoff(options) ? 'handoff' : 'interrupted'
}

// Mirrors auth.rs SECOND_FACTOR_LIFETIME.
export const MFA_TOKEN_LIFETIME_S = 300
// Mirrors auth.rs SECOND_FACTOR_ATTEMPTS.
export const MFA_MAX_TRIES = 5

export interface MfaBack {
  reason: 'took_long' | 'too_many_codes'
}

export function createMfaAttempt (receivedAt: number) {
  let wrongCodes = 0

  return async (mfaToken: string, code: string): Promise<SignInSession | MfaBack> => {
    if (wrongCodes >= MFA_MAX_TRIES) return { reason: 'too_many_codes' }
    if (Date.now() - receivedAt >= MFA_TOKEN_LIFETIME_S * 1000) return { reason: 'took_long' }
    try {
      return await apiFetch<SignInSession>('/v1/auth/mfa', { method: 'POST', body: { mfa_token: mfaToken, code } })
    } catch (error) {
      if (error instanceof ApiProblem && error.status === 401) {
        if (error.detail === 'too many wrong codes; sign in again') return { reason: 'too_many_codes' }
        if (['that sign-in has expired; sign in again', 'your account security changed; sign in again', 'that account no longer exists'].includes(error.detail)) {
          return { reason: 'took_long' }
        }
        if (++wrongCodes >= MFA_MAX_TRIES) return { reason: 'too_many_codes' }
        if (Date.now() - receivedAt >= MFA_TOKEN_LIFETIME_S * 1000) return { reason: 'took_long' }
      }
      throw error
    }
  }
}

export type AuthIssue = (
  | { kind: 'offline' | 'suspended' | 'server' }
  | { kind: 'limited', seconds: number }
) & { code?: string, requestId?: string | null }

export function signInIssue (error: unknown, allowLimit = true): AuthIssue {
  if (error instanceof ApiOffline) return { kind: 'offline' }
  if (isStaffSuspended(error)) return { kind: 'suspended' }
  if (allowLimit && error instanceof ApiProblem && error.status === 429) {
    return { kind: 'limited', seconds: error.retryAfterS ?? 60 }
  }
  return { kind: 'server' }
}

let leaving = false

/**
 * Ends this client's own console session (`/v1/auth/sign-out`), then makes the ONE navigation
 * of an accounts-host sign-out: a hidden same-origin form POST to the console's
 * `/logout` (mirroring Control's `signOutCentral`) — the console only ends the
 * session on POST; a GET merely redirects to `/sign-out`, a page this router
 * has not got. It names client `accounts` and its registered post-logout
 * redirect, this site's `/signin` (KAN-9877).
 */
export async function signOut (doc: Document = document): Promise<void> {
  if (leaving) return
  leaving = true
  // 1. the client's own session (bearer), 2. the browser session (the form below), 3. the tokens here. Each step
  // survives the failure of the one before it.
  try {
    if (!await (await import('./oauth')).endClientSession()) {
      leaving = false
      return
    }
  } catch { /* the chunk did not load: the tokens go in step 3 below */ }
  let form: HTMLFormElement | null = null
  try {
    form = doc.createElement('form')
    form.method = 'POST'
    form.action = '/logout'
    for (const [name, value] of [['client_id', ACCOUNTS_CLIENT_ID], ['post_logout_redirect_uri', `${window.location.origin}/signin`]]) {
      const field = doc.createElement('input')
      field.type = 'hidden'
      field.name = name
      field.value = value
      form.appendChild(field)
    }
    form.style.display = 'none'
    doc.body.appendChild(form)
    // 3. gone locally, whatever the first two did: synchronously, with no dependence on the lazy OAuth chunk.
    // A page without an account view cannot say whose hint it is. One account signs in at a time, so all go.
    const view = accountView()
    if (view) view.forgetPasskey()
    else forgetPasskeys()
    clearTokensNow()
    form.submit()
  } catch (error) {
    // Navigation never started: let a later click try again.
    leaving = false
    form?.remove()
    throw error
  }
}

export function resetSignOutForTests () {
  leaving = false
}

/**
 * Typed HTTP client for the account pages on `accounts.muon3d.com`.
 *
 * Uses `apiFetch` with the account pages' own bearer token (`oauth.ts`; the console never reads its cookie on `/v1`), keeping the accounts bundle
 * free of Vuetify, Moonraker, and Control's
 * Vuex store. Only existing console endpoints are required; optional future
 * endpoints return `null` on 404/405/501 so callers render their empty or
 * disabled state cleanly.
 */
import { ApiOffline, ApiProblem, apiFetch, clearTokensNow, mayTripToSignIn } from './api'
import { accountView, requireAccountView } from './shown-account'
import { leaveDoneNotice } from './notices'
import { phoneApprovalEnabled } from './phone-feature'

export { ApiOffline, ApiProblem }

export interface AccountDeletion {
  requested_at: number
  delete_after: number
}

export interface ProfileImages { picture?: string, banner?: string }

export interface AccountProfile {
  images?: ProfileImages
  id: string
  email: string
  name: string
  display_name?: string
  avatar_url?: string | null
  created_at?: number
  email_verified?: boolean
  has_password?: boolean
  two_step?: boolean
  password_changed_at?: number | null
  deletion?: AccountDeletion | null
  staff_role?: string | null
}

export interface AccountApprover {
  id: string
  name: string
  app?: string
  created_at?: number
  last_used_at?: number | null
}

export interface AccountSignInInfo {
  approvers?: AccountApprover[]
  app_approval?: boolean
  authenticator?: boolean
  password: boolean
  passkeys: number
  identities: string[]
  two_step: boolean
  recovery_left?: number
  email_links?: boolean
}

export interface AccountMe {
  account: AccountProfile
  email_verified?: boolean
  passkey_prompt?: 'show' | 'hidden'
  staff_role?: string | null
  staff_roles?: string[]
  sign_in?: AccountSignInInfo
  two_step?: { enabled: boolean, recovery_left: number | null, recovery_generated_at: number | null } | null
  email_pending?: { address: string, expires_at: number } | null
}

// Optional snapshot on a printer returned by the account list.
export interface PrinterJob {
  state: string
  filename?: string | null
  progress?: number | null
  print_duration?: number | null
  read_at?: number | null
}

export interface AccountPrinter {
  job?: PrinterJob | null
  id: string
  name: string
  model?: string
  version?: string
  linked_at?: number
  last_seen?: number
  online?: boolean
  role?: 'operator' | 'viewer'
  shared?: boolean
  share_id?: string
  shared_by?: string | null
  sharer?: { account_id: string, display_name: string } | null
  ends_at?: number | null
  last_used_at?: number | null
  last_route?: 'lan' | 'cloud' | 'ble' | null
  share_count?: number | null
}

export interface AccountPrinterShare {
  id: string
  printer_id: string
  email: string
  role: 'operator' | 'viewer' | string
  ends_at?: number | null
  created_at?: number
  name?: string
  avatar_url?: string | null
}

export interface AccountPrinterInvite {
  id: string
  printer_id: string
  email: string
  role: string
  ends_at?: number | null
  created_at?: number
}

/** An invite to this account's confirmed address (`GET /v1/me/invites`). */
export interface AccountMyInvite {
  id: string
  printer_id: string
  printer_name: string
  invited_by: string
  role: string
  ends_at?: number | null
}

export interface AccountPasskey {
  id: string
  name: string
  created_at: number
  last_used_at: number | null
}

export interface AccountIdentity {
  provider: string
  email: string | null
  label?: string | null
  created_at: number
}

export interface RememberedBrowser {
  id: string
  device_label: string
  current?: boolean
}

export interface AccountSession {
  id: string
  device: string
  endpoint_id?: string | null
  kind: 'legacy' | 'rotating' | 'browser' | 'app' | string
  client_id?: string | null
  created_at: number
  last_used_at: number | null
  expires_at?: number
  current: boolean
  device_label?: string | null
  parent_id?: string | null
  place?: string | null
}

export interface AccountEventItem {
  id: string
  kind: string
  detail?: Record<string, unknown>
  at: number | string
  device?: string | null
  place?: string | null
}

export interface AccountActivityLogPage {
  items: AccountEventItem[]
  next_cursor: string | null
}

export interface AccountConnectedApp {
  client_id: string
  name: string | null
  publisher?: string | null
  first_party?: boolean
  verified?: boolean
  known?: boolean
  redirect_hosts?: string[]
  client_uri?: string | null
  scopes: string[]
  approved_at?: number | null
  first_used_at?: number | null
  last_used_at?: number | null
  sessions?: number
  current?: boolean
}

export interface AccountPreferences {
  email_access_requests: boolean
  email_shared_with_you: boolean
  email_community: boolean
  email_news: boolean
  auto_reports?: boolean
}

export interface AccountExportItem {
  id: string
  status: 'queued' | 'building' | 'pending' | 'ready' | 'failed' | 'expired'
  requested_at?: number | string | null
  ready_at?: number | string | null
  expires_at?: number | string | null
  size_bytes?: number | null
}

export interface AccountActivityDay {
  day: string
  print_seconds: number
  prints: number
  by_printer?: Array<{ printer_id: string, print_seconds: number, prints: number }>
}

export interface AccountActivityResponse {
  from: string
  to: string
  printers: Array<{ id: string, name: string }>
  days: AccountActivityDay[]
  totals: {
    print_seconds: number
    prints: number
    active_days: number
    busiest: { printer_id: string, print_seconds: number } | null
  }
}

export interface AccountConfig {
  pat_control?: boolean
  passkey_rp_id?: string
}

/** A personal access token as the console lists it (no secret, ever). */
export interface AccountToken {
  id: string
  name: string
  prefix: string
  last4?: string | null
  scope?: 'everything' | 'apps' | 'permissions' | string | null
  apps?: string[] | 'all' | null
  permissions?: string[] | null
  expires_at: number | null
  created_at: number
  last_used_at: number | null
  last_used_client?: string | null
  last_used_place?: string | null
  grace_until?: number | null
  status: 'active' | 'expired' | 'revoked' | string
}

/** The make call's answer: the token and its secret. The secret is in this answer and nowhere else. */
export interface CreatedAccountToken extends AccountToken {
  token: string
}

export interface CreateAccountTokenBody {
  name: string
  expires_in_days: number | null
  apps: string[]
  permissions: string[]
  /** Only these printers. Left out: every printer (read-only tokens), or the printers owned now (a token that writes). */
  printer_ids?: string[]
}

export interface AccountTokenList {
  tokens: AccountToken[]
  limit: number | null
  grantable_permissions?: string[]
  allow_no_expiry?: boolean
}

export interface ReauthBody {
  password?: string
  code?: string
}

export function isReauthRequired (error: unknown): boolean {
  return error instanceof ApiProblem && error.status === 403 && (error.ext.reauth_required === true ||
    ['console.auth.reauth_required', 'reauth_required'].includes(error.code))
}

export function confirmationMessage (err: unknown): string {
  if (err instanceof ApiOffline) return 'Check your connection and try again.'
  if (!(err instanceof ApiProblem)) return 'Couldn’t confirm it’s you. Try again.'
  if (err.status === 429) return 'Too many attempts. Wait a few minutes and try again.'
  if (err.status === 401) return 'Check your password and use a new code if asked. If this keeps happening, sign in again.'
  if (/passkey it had|staff role.*passkey/i.test(err.detail) && isReauthRequired(err)) {
    return 'Confirm with a passkey you had before signing in, or ask your account administrator for help.'
  }
  if (/authenticator|current code/i.test(err.detail)) return 'Use a new authenticator code or an unused recovery code and try again.'
  if (/custodian|staff role/i.test(err.detail)) return 'Ask your account administrator for help changing how you sign in.'
  if (/unverified|verify your email/i.test(err.detail)) return 'Verify your email address in Profile and try again.'
  if (/password/i.test(err.detail)) return 'Check your password and try again. Use a new code if asked.'
  if (err.status === 409) return 'That passkey may already be registered. Check your passkeys and try another device.'
  if (err.status === 400) return 'Passkey setup expired or could not be verified. Start again.'
  return 'Couldn’t confirm it’s you. Sign in again and retry the change.'
}

export function isMissingEndpoint (error: unknown): boolean {
  return error instanceof ApiProblem && [404, 405, 501].includes(error.status)
}

export function isUnauthorized (error: unknown): boolean {
  return error instanceof ApiProblem && error.status === 401
}

/** Goes to sign-in, unless this tab was just sent there (KAN-9877: never a loop). True when it went. */
export function redirectToSignIn (go: (url: string) => void = url => window.location.assign(url)): boolean {
  if (!mayTripToSignIn()) return false
  const ret = `${window.location.pathname}${window.location.search}${window.location.hash}`
  // Sign-in hands off to `/authorize`, which comes back to `/auth/callback` with a code for this tab's PKCE state.
  import('./oauth').then(m => m.beginAuthorize(ret, false)).then(
    url => go(`/signin?client=accounts&return=${encodeURIComponent(url.slice(window.location.origin.length))}`),
    () => go(`/signin?client=accounts&return=${encodeURIComponent(ret)}`)
  )
  return true
}

/** What sign-in says after a change that ended this session. */
const doneTexts = {
  email_links: 'Emailed sign-in links changed. Sign in again.',
  password: 'Password changed. Sign in with your new password.',
  two_step_on: 'Two-step verification is on. Sign in again with a code from your app.',
  two_step_off: 'Two-step verification is off. Sign in again.',
  recovery_codes: 'Your new recovery codes are ready to use. Sign in again.',
  passkey_removed: 'Passkey removed. Sign in again.',
  provider_unlinked: 'Sign-in unlinked. Sign in again.',
  deletion: 'Your account will be deleted in 14 days. To keep it, sign in before then and press Keep my account.'
} as const

export type DoneKind = keyof typeof doneTexts

/**
 * The console ended this session together with the change (`signed_out` in its answer): the tokens are spent, so they go,
 * and sign-in says what happened instead of a load error. Never held back by the loop guard: the person did this.
 */
export function signInAfter (done: DoneKind, go: (url: string) => void = url => window.location.assign(url)) {
  clearTokensNow()
  goToSignInAfter(done, go)
}

/** The second half, for a page that dropped the tokens when the session ended and still had something to show. */
export function goToSignInAfter (done: DoneKind, go: (url: string) => void = url => window.location.assign(url)) {
  leaveDoneNotice(doneTexts[done])
  go(`/signin?return=${encodeURIComponent(done === 'deletion' ? '/account' : window.location.pathname)}`)
}

/**
 * Where the account token goes (an allow-list): the account, its printers, the config and this client's sign-out. Not
 * `/v1/printers/:id/access` (the console refuses a client token there), not `/v1/handoff`, not `/v1/client-events`
 * (anonymous): those go with the cookie only.
 */
const BEARER = /^\/v1\/(?:me|tokens|config|auth\/sign-out|printers(?!\/[^/?]+\/access(?:[?#]|$)))(?:[/?#]|$)/

function req<T> (method: string, path: string, body?: unknown, responseType?: 'zip'): Promise<T> {
  if (!BEARER.test(path)) return apiFetch<T>(path, { method, body, responseType })
  const write = method !== 'GET'
  const view = accountView()
  const profile = !write && path === '/v1/me'
  return import('./oauth').then(m => m.withAccountToken(async bearer => {
    if (!view && write) throw new Error('Load your account before making changes.')
    const me = await view?.check(bearer, profile ? 'profile' : write ? 'write' : 'read')
    if (view) {
      m.checkAccessToken(bearer)
      view.assertOpen()
      if (profile) return me as T
    }
    const headers = write ? view?.headers(bearer) : undefined
    return apiFetch<T>(path, { method, body, bearer, responseType, headers })
  }))
    .catch(err => {
      if (err instanceof ApiProblem && err.status === 403 && /^(?:HTTP[ _]?403|Forbidden|403|$)/i.test(err.title)) {
        const title = confirmationMessage(err)
        throw new ApiProblem({ ...err, title, detail: /^HTTP[ _]?403/i.test(err.detail) ? title : err.detail })
      }
      throw err
    })
}

// A confirmation session has its own lifetime. Renew only the page session.
export async function confirmationHeaders () {
  const view = requireAccountView()
  const oauth = await import('./oauth')
  return oauth.withAccountToken(async bearer => {
    await view.check(bearer, 'write')
    oauth.checkAccessToken(bearer)
    return view.headers(bearer)
  })
}

async function registration<T> (path: '/v1/me/passkeys/options' | '/v1/me/passkeys', bearer?: string, body?: unknown) {
  if (!bearer) return req<T>('POST', path, body)
  return apiFetch<T>(path, { method: 'POST', bearer, body, headers: await confirmationHeaders() })
}

async function optionalReq<T> (method: string, path: string): Promise<T | null> {
  try {
    return await req<T>(method, path)
  } catch (error) {
    if (isMissingEndpoint(error)) return null
    throw error
  }
}

export function normalizeMe (raw: AccountMe): AccountMe {
  const account: AccountProfile = {
    ...raw.account,
    images: {},
    name: raw.account?.name || raw.account?.display_name || '',
    email_verified: raw.email_verified ?? raw.account?.email_verified ?? true
  }
  const left = raw.two_step?.recovery_left
  const signIn: AccountSignInInfo = {
    password: raw.sign_in?.password ?? Boolean(account.has_password),
    passkeys: raw.sign_in?.passkeys ?? 0,
    identities: raw.sign_in?.identities ?? [],
    two_step: raw.sign_in?.two_step ?? raw.two_step?.enabled ?? Boolean(account.two_step),
    recovery_left: raw.sign_in?.recovery_left ?? (typeof left === 'number' ? left : undefined),
    email_links: raw.sign_in?.email_links
  }
  if (phoneApprovalEnabled && Array.isArray(raw.sign_in?.approvers)) {
    signIn.approvers = raw.sign_in.approvers
    signIn.app_approval = raw.sign_in.app_approval
    signIn.authenticator = raw.sign_in.authenticator
  }
  return {
    ...raw,
    account,
    email_verified: account.email_verified,
    sign_in: signIn
  }
}

/** This page's own speed and error reports (`vitals.ts`) follow the account's "Crash and failure reports" switch. */
let choiceSaves = 0
function keepReportsChoice (prefs: AccountPreferences, saves = choiceSaves): AccountPreferences {
  // A slow answer from before a save must not bring the old choice back.
  if (saves === choiceSaves && typeof prefs.auto_reports === 'boolean') {
    try {
      window.localStorage.setItem('muon3d.reports', prefs.auto_reports ? 'on' : 'off')
    } catch { /* No storage: `vitals.ts` can't read a choice either. */ }
  }
  return prefs
}

// Local phone approval fixture only.
export const approverApi = phoneApprovalEnabled
  ? {
      rename: (id: string, name: string, reauth: ReauthBody) =>
        req<{ ok: boolean }>('PATCH', `/v1/me/approvers/${encodeURIComponent(id)}`, { name, ...reauth }),
      remove: (id: string, reauth: ReauthBody) =>
        req<{ ok: boolean }>('DELETE', `/v1/me/approvers/${encodeURIComponent(id)}`, reauth),
      setEnabled: (enabled: boolean, reauth: ReauthBody) =>
        req<{ ok: boolean }>('PUT', '/v1/me/approvers', { enabled, ...reauth })
    }
  : undefined

export const accountsApi = {
  config: () => optionalReq<AccountConfig>('GET', '/v1/config'),
  me: async () => normalizeMe(await req<AccountMe>('GET', '/v1/me')),
  images: () => req<ProfileImages>('GET', '/v1/me/ui-preferences'),
  updateImage: (kind: 'picture' | 'banner', url: string | null) =>
    req<ProfileImages>('PATCH', '/v1/me/ui-preferences', { [kind]: url }),
  rename: (name: string) => req<{ account: AccountProfile }>('PATCH', '/v1/me', { name }),
  resendVerification: () => req<{ ok: boolean, already_verified?: boolean }>('POST', '/v1/me/email/verification'),

  printers: async () => (await req<{ printers: AccountPrinter[] }>('GET', '/v1/printers')).printers ?? [],
  removePrinter: (id: string) => req<{ ok: boolean }>('DELETE', `/v1/printers/${encodeURIComponent(id)}`),
  shares: async (printerId: string) => (await req<{ shares: AccountPrinterShare[] }>('GET', `/v1/printers/${encodeURIComponent(printerId)}/shares`)).shares ?? [],
  invites: async (printerId: string) => (await req<{ invites: AccountPrinterInvite[] }>('GET', `/v1/printers/${encodeURIComponent(printerId)}/invites`)).invites ?? [],
  sendInvite: (printerId: string, email: string, role: string) =>
    req<{ invite: AccountPrinterInvite }>('POST', `/v1/printers/${encodeURIComponent(printerId)}/invites`, { email, role, ends_at: null }),
  myInvites: async () => (await req<{ invites: AccountMyInvite[] }>('GET', '/v1/me/invites')).invites ?? [],
  acceptInvite: (inviteId: string) =>
    req<{ share: AccountPrinterShare }>('POST', `/v1/me/invites/${encodeURIComponent(inviteId)}/accept`),
  removeShare: (printerId: string, shareId: string) =>
    req<{ ok: boolean }>('DELETE', `/v1/printers/${encodeURIComponent(printerId)}/shares/${encodeURIComponent(shareId)}`),
  withdrawInvite: (printerId: string, inviteId: string) =>
    req<{ ok: boolean }>('DELETE', `/v1/printers/${encodeURIComponent(printerId)}/invites/${encodeURIComponent(inviteId)}`),

  events: async () => {
    const res = await optionalReq<{ events?: AccountEventItem[] }>('GET', '/v1/me/events')
    return res?.events ?? []
  },
  /** E04 SPEC 9.3: `GET /v1/me/activity-log`, newest first, 1 to 50 per page. */
  activityLog: async (opts: { kind?: string, limit?: number, cursor?: string | null } = {}): Promise<AccountActivityLogPage> => {
    const q = new URLSearchParams()
    if (opts.kind) q.set('kind', opts.kind)
    q.set('limit', String(opts.limit ?? 20))
    if (opts.cursor) q.set('cursor', opts.cursor)
    const res = await optionalReq<Partial<AccountActivityLogPage>>('GET', `/v1/me/activity-log?${q}`)
    return { items: res?.items ?? [], next_cursor: res?.next_cursor ?? null }
  },
  activity: (days = 371) => optionalReq<AccountActivityResponse>('GET', `/v1/me/activity?days=${days}`),

  passkeys: async () => (await req<{ passkeys: AccountPasskey[] }>('GET', '/v1/me/passkeys')).passkeys ?? [],
  passkeyCreateOptions: (bearer?: string, proof?: ReauthBody) =>
    registration<{ ceremony_id: string, options: { publicKey: Record<string, unknown> }, needs?: string[] }>('/v1/me/passkeys/options', bearer, proof),
  passkeyCreate: (ceremonyId: string, credential: unknown, name: string, reauth: ReauthBody = {}, bearer?: string) =>
    registration<{ id: string, name: string }>('/v1/me/passkeys', bearer, { ceremony_id: ceremonyId, credential, name, ...reauth }),
  renamePasskey: (id: string, name: string, reauth: ReauthBody = {}) =>
    req<{ id: string, name: string }>('PATCH', `/v1/me/passkeys/${encodeURIComponent(id)}`, { name, ...reauth }),
  removePasskey: (id: string, reauth: ReauthBody = {}) =>
    req<{ ok: boolean, signed_out?: boolean }>('DELETE', `/v1/me/passkeys/${encodeURIComponent(id)}`, reauth),
  // Passkey reauth, as Control's `confirmAccount` does it (options, ceremony,
  // then the answer) but on this origin's session cookie: the sensitive call
  // is then retried with no body, the fresh confirmation being on the session.
  passkeyReauthOptions: () => req<{ ceremony_id: string, options: { publicKey: Record<string, unknown> }, expires_at: number }>('POST', '/v1/me/reauth/passkey/options', {}),
  passkeyReauth: (ceremonyId: string, credential: unknown) =>
    req<{ ok: boolean }>('POST', '/v1/me/reauth/passkey', { ceremony_id: ceremonyId, credential }),

  identities: async () => (await req<{ identities: AccountIdentity[] }>('GET', '/v1/me/identities')).identities ?? [],
  setEmailLinks: (emailLinks: boolean, reauth: ReauthBody = {}) =>
    req<{ ok: boolean, email_links: boolean, signed_out?: boolean }>('PUT', '/v1/me/sign-in-options', { email_links: emailLinks, ...reauth }),
  unlinkIdentity: (provider: string, reauth: ReauthBody = {}) =>
    req<{ ok: boolean, signed_out?: boolean }>('DELETE', `/v1/me/identities/${encodeURIComponent(provider)}`, reauth),

  changePassword: (newPassword: string, reauth: ReauthBody = {}) =>
    req<{ ok: boolean, signed_out?: boolean }>('PUT', '/v1/me/password', { new_password: newPassword, ...reauth }),
  /** Mails a link to the new address; the address changes when that link is opened. */
  changeEmail: (email: string, reauth: ReauthBody = {}) => req<{ ok: boolean }>('PUT', '/v1/me/email', { email, ...reauth }),
  cancelEmailChange: () => req<{ ok: boolean }>('DELETE', '/v1/me/email/pending'),
  totpBegin: (reauth: ReauthBody = {}) => req<{ secret: string, otpauth_url: string }>('POST', '/v1/me/totp', reauth),
  totpConfirm: (code: string) => req<{ ok: boolean, recovery_codes: string[], signed_out?: boolean }>('POST', '/v1/me/totp/confirm', { code }),
  totpOff: (code: string) => req<{ ok: boolean, signed_out?: boolean }>('DELETE', '/v1/me/totp', { code }),
  newRecoveryCodes: (reauth: ReauthBody = {}) =>
    req<{ ok: boolean, recovery_codes: string[], signed_out?: boolean }>('POST', '/v1/me/totp/recovery-codes', reauth),

  rememberedBrowsers: async () => {
    const result = await optionalReq<{ browsers: RememberedBrowser[] }>('GET', '/v1/me/remembered-browsers')
    if (!result) return null
    if (!Array.isArray(result.browsers) || !result.browsers.every(row =>
      typeof row?.id === 'string' && row.id && row.id !== '..' && row.id !== '.' && typeof row.device_label === 'string'
    )) throw new Error('Unexpected browser list')
    return result.browsers
  },
  forgetBrowser: async (id: string, reauth: ReauthBody) => {
    const res = await req<{ ok: boolean } | undefined>('DELETE', `/v1/me/remembered-browsers/${encodeURIComponent(id)}`, reauth)
    return res === undefined || res.ok
  },
  sessions: async () => (await req<{ sessions: AccountSession[] }>('GET', '/v1/me/sessions')).sessions ?? [],
  endDevice: (id: string) => req<{ ok: boolean, ended?: number }>('DELETE', `/v1/me/devices/${encodeURIComponent(id)}`),
  endSession: (id: string) => req<{ ok: boolean }>('DELETE', `/v1/me/sessions/${encodeURIComponent(id)}`),
  endOtherSessions: () => req<{ ok: boolean, ended?: number }>('DELETE', '/v1/me/sessions?scope=others'),

  tokens: async (): Promise<AccountTokenList> => {
    const res = await req<AccountTokenList>('GET', '/v1/tokens')
    return {
      tokens: res.tokens ?? [],
      limit: res.limit ?? null,
      grantable_permissions: res.grantable_permissions,
      allow_no_expiry: res.allow_no_expiry === true
    }
  },
  /** The second factor travels inside `reauth`, not beside the body (the console's make route). */
  createToken: (body: CreateAccountTokenBody, reauth: ReauthBody = {}) =>
    req<CreatedAccountToken>('POST', '/v1/tokens', Object.keys(reauth).length ? { ...body, reauth } : body),
  /** A new secret for the same token; the old one keeps working for `graceHours` (0 to 168). The answer carries the new secret once. */
  rotateToken: (id: string, graceHours: number, reauth: ReauthBody = {}) =>
    req<CreatedAccountToken>('POST', `/v1/tokens/${encodeURIComponent(id)}/rotate`, Object.keys(reauth).length ? { grace_hours: graceHours, reauth } : { grace_hours: graceHours }),
  revokeToken: (id: string) => req<{ id: string, revoked: boolean }>('DELETE', `/v1/tokens/${encodeURIComponent(id)}`),

  connectedApps: async () => (await req<{ apps: AccountConnectedApp[] }>('GET', '/v1/me/connected-apps')).apps ?? [],
  disconnectApp: (clientId: string) =>
    req<{ ok: boolean, client_id: string, sessions_ended: number }>('DELETE', `/v1/me/connected-apps/${encodeURIComponent(clientId)}`),

  preferences: async () => {
    const saves = choiceSaves
    const raw = await optionalReq<AccountPreferences | { preferences: AccountPreferences }>('GET', '/v1/me/preferences')
    if (!raw) return null
    return keepReportsChoice('preferences' in raw ? raw.preferences : raw, saves)
  },
  setPreferences: async (patch: Partial<AccountPreferences>) => {
    // Another switch's answer may be older than the reports choice: only its own save counts.
    const reports = 'auto_reports' in patch
    if (reports) choiceSaves++
    const raw = await req<AccountPreferences | { preferences: AccountPreferences }>('PUT', '/v1/me/preferences', patch)
    // Again: a read that began while this was on its way may carry the old choice too.
    if (reports) choiceSaves++
    const prefs = 'preferences' in raw ? raw.preferences : raw
    return reports ? keepReportsChoice(prefs) : prefs
  },

  exports: async () => {
    const raw = await optionalReq<AccountExportItem[] | { exports: AccountExportItem[] }>('GET', '/v1/me/exports')
    if (!raw) return null
    return Array.isArray(raw) ? raw : (raw.exports ?? [])
  },
  downloadExport: (id: string, body: ReauthBody) => req<Blob>('POST', `/v1/me/exports/${encodeURIComponent(id)}/download`, body, 'zip'),
  requestExport: async (reauth: ReauthBody = {}) => (await req<{ export: AccountExportItem }>('POST', '/v1/me/exports', reauth)).export,
  deleteAccount: (reauth: ReauthBody = {}) => req<{ ok: boolean, delete_after?: number, signed_out?: boolean }>('DELETE', '/v1/me', reauth),
  cancelDeletion: () => req<{ ok: boolean }>('POST', '/v1/me/deletion/cancel')
}

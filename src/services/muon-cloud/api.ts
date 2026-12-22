/**
 * The Muon3D account console's HTTP API.
 *
 * Fluidd is served either by the printer (LAN) or by the console itself. In
 * both cases the console is reached at `cloudBaseUrl()`: the page's own origin
 * when the console serves Fluidd, or the URL saved in `muon.cloud.url`.
 */

import { confirmedAccountId, currentAccount, rotateConfirmed } from './account-events'
import { clearDeletion, deletionRevision, observeDeletion } from './deletion'
import { isPrinterSecureOrigin } from '@/services/secure-origin'
import type { MeOrgMembership, PrinterAccessNetwork, PrinterOrgFields } from '@/services/org/types'
import { accountsOrigin, accountsSignInEnabled, e2eOrigin } from './accounts'
import { announceToOtherTabs, cookieMode, cookieSignedIn, isStamp, markCookieSignedIn, markCookieSignedOut, sessionGeneration, setCookieMode, STAMP_PREFIX } from './session'
import { rememberRelayUrl } from './relay'
import { noteCloudReached, noteCloudUnreachable } from './outage'
export { deletionState } from './deletion'

export const TOKEN_KEY = 'muon.cloud.token'
/** Only a central-login session (`WEB-12`) has one; it refreshes at `/token`. */
export const REFRESH_KEY = 'muon.cloud.refresh'
const URL_KEY = 'muon.cloud.url'

/** This surface's id in the console's client registry (`clients.json`). */
export const CLIENT_ID = 'fluidd'

/** The console client for a page on a printer's own secure address (KAN-2198): no refresh token, a short access token. */
export const PRINTER_CLIENT_ID = 'printer-local'

/** The `client_id` this page sends to the console: one choice, used by every call. */
export function clientId (location: Pick<Location, 'protocol' | 'hostname'> | undefined = globalThis.location): string {
  return location && isPrinterSecureOrigin(location) ? PRINTER_CLIENT_ID : CLIENT_ID
}

export interface CloudAccount {
  id: string;
  email: string;
  name: string;
  created_at: number;
  deletion?: { requested_at: number, delete_after: number } | null;
  /**
   * Muon staff (KAN-5207): `"admin"` or `"moderator"`, `null` or absent for everyone else and for a console that does
   * not send it yet. Read from `GET /v1/me`'s `staff_role`. Only a convenience gate: the console enforces.
   */
  staff_role?: string | null;
}

export interface CloudPrinter extends Partial<PrinterOrgFields> {
  id: string;
  name: string;
  model: string;
  version: string;
  linked_at: number;
  last_seen: number;
  online: boolean;
  online_since: number | null;
  /**
   * The account's role on this printer: `operator` for a printer the
   * account linked (its owner) or a share to operate it, `viewer` for a
   * share to watch it. Absent from an older console.
   */
  role?: 'operator' | 'viewer';
  /** A live share to this account, not a printer it linked. */
  shared?: boolean;
  /** When a share ends (seconds), or null. */
  ends_at?: number | null;
  /** The sharer's display name (never an address), on a shared printer. */
  shared_by?: string | null;
  /** The same sharer, structured (muon-link-cloud #115). */
  sharer?: Sharer | null;
  /** Who finds the printer in the nearby list. Only on a printer this account linked (#114). */
  discovery?: DiscoveryLevel | null;
  /** The printer's own HTTPS name while its certificate lasts, else null (muon-link-cloud #133). */
  secure_name?: string | null;
}

export interface Sharer {
  account_id: string;
  display_name: string;
}

/** `open` everyone; `signed_in` anyone signed in; `chosen` you and people you share with; `link` you and anyone with an invite link. */
export type DiscoveryLevel = 'open' | 'signed_in' | 'chosen' | 'link'

/** A note for the signed-in account (muon-link-cloud #116). Newest first. */
export interface Notice {
  id: string;
  kind: string;
  printer_id: string | null;
  shared_by: string | null;
  sharer: Sharer | null;
  created_at: number;
  read_at: number | null;
}

export interface CloudConfig {
  relay_url: string;
  orchestrator_id: string;
  authority_key: string;
}

export interface AccessHandoff extends PrinterAccessNetwork {
  printer_id: string;
  relay_url: string;
  role: string;
  grant_id: string;
  expires_at: number;
}

export type LinkState = 'waiting' | 'awaiting_confirmation' | 'linked' | 'declined' | 'expired'

/** What `POST /token` answers: a rotating session issued to this client. */
export interface TokenSession {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
  account?: CloudAccount;
}

export interface Approval {
  id: string;
  kind: 'link_join';
  printer_id: string;
  printer_name: string;
  link_id: string;
  role: string;
  state: 'pending' | 'allowed' | 'refused' | 'expired';
  created_at: number;
  expires_at: number;
  answered_at: number | null;
}

export interface Share {
  id: string;
  printer_id: string;
  email: string;
  role: string;
  level: string;
  ends_at: number | null;
  created_at: number;
}

export type JoinAnswer =
  | { state: 'joined', printer_id: string, share: Share }
  | { state: 'pending', printer_id: string, approval: Approval }

export class CloudError extends Error {
  constructor (message: string, readonly status: number, readonly code?: string, readonly body: Record<string, unknown> = {}, readonly retryAfterMs?: number) {
    super(message)
  }

  get deletionPending (): boolean {
    return this.status === 403 && this.body.deletion_pending === true
  }
}

function readStorage (key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeStorage (key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // Private mode: the session lasts as long as the tab.
  }
}

/**
 * The production console's two names (KAN-414). control.muon3d.com is its name
 * from KAN-404 on; app.muon3d.com keeps answering while printers and installed
 * apps still use it. The console serves this page under either, and both are
 * the same console: the same accounts, sessions and codes.
 */
export const CONSOLE_ORIGINS: readonly string[] = ['https://control.muon3d.com', 'https://app.muon3d.com']

/** Whether `a` and `b` are one console: the same origin, or its two names. */
export function sameConsole (a: string, b: string): boolean {
  const x = a.replace(/\/$/, '')
  const y = b.replace(/\/$/, '')
  return x === y || (CONSOLE_ORIGINS.includes(x) && CONSOLE_ORIGINS.includes(y))
}

/** What `GET /v1/links/nearby` answers. */
export interface NearbyAnswer {
  printers: Array<{ printer_id: string, name: string, model: string, linked: boolean, access?: 'open' | 'locked' | 'yours', local_addrs?: string[], secure_name?: string | null, wt?: string | null }>;
}

export function cloudBaseUrl (): string {
  // A saved console address is honoured only where the page's storage can be
  // trusted. On a plain-HTTP page anything on the network can write it, and
  // would choose where the page's calls and "open" links go (KAN-2192).
  const saved = cloudTokensPersist() ? readStorage(URL_KEY) : null
  if (saved) return saved.replace(/\/$/, '')
  // A page the console serves talks to the console under the name it was
  // opened by, whichever name the build was made for: its sign-in, its cookie
  // and its redirect URI all belong to that name.
  if (CONSOLE_ORIGINS.includes(window.location.origin)) return window.location.origin
  const configured = import.meta.env.VUE_MUON_CLOUD_URL as string | undefined
  if (configured) return configured.replace(/\/$/, '')
  return window.location.origin
}

/** The IPv6-only name of the console's `/v1/links/nearby` (KAN-9651). Its address is AAAA only. */
const NEARBY_V6_ORIGIN = 'https://nearby6.muon3d.com'

/** How long the IPv6 nearby question gets. A browser with no IPv6 fails at once; one that hangs must not matter. */
export const NEARBY_V6_TIMEOUT_MS = 2500

/**
 * Where to ask for nearby printers over IPv6 as well (KAN-9651): the console sees an IPv4 caller by exact address
 * and an IPv6 caller by /64, and `control.muon3d.com` has no IPv6 address, so a printer whose connection runs over
 * IPv6 only shows up on this second host. `VUE_MUON_CLOUD_NEARBY6_URL` sets it; unset, it is on for the production
 * console and off for staging and local pages.
 */
export function nearbyV6BaseUrl (): string | null {
  const configured = (import.meta.env.VUE_MUON_CLOUD_NEARBY6_URL as string | undefined)?.trim()
  if (configured) return configured.replace(/\/$/, '')
  return CONSOLE_ORIGINS.includes(cloudBaseUrl()) ? NEARBY_V6_ORIGIN : null
}

/**
 * Where `/authorize`, `/token` and `/logout` are: the accounts issuer when sign-in goes through accounts
 * (KAN-7197, flag and origin gated), otherwise the console, as before. `/v1` calls stay on `cloudBaseUrl()`.
 */
export function authServerUrl (): string {
  return accountsSignInEnabled() ? accountsOrigin() : cloudBaseUrl()
}

export function setCloudBaseUrl (url: string | null) {
  writeStorage(URL_KEY, url)
}

/**
 * Whether cloud tokens may sit in localStorage on this origin (KAN-1800,
 * H2/B9). Plain HTTP on the printer's own address (`*.local`, 10.42.0.1 on
 * the hotspot, any LAN IP) lets anyone on the network read or inject script
 * into the origin, so the long-lived pair must not outlive the tab there.
 * HTTPS and loopback (a secure context, and the dev server) keep it.
 */
export function cloudTokensPersist (location: Pick<Location, 'protocol' | 'hostname'> | undefined = globalThis.location): boolean {
  // No page (a worker or a test in node): nothing to judge, keep the old path.
  if (!location) return true
  // A printer's own secure address holds the session in memory only (KAN-2198).
  if (isPrinterSecureOrigin(location)) return false
  return secureContext(location)
}

function secureContext (location: Pick<Location, 'protocol' | 'hostname'>): boolean {
  return location.protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
}

/**
 * Whether this page may hold a Muon3D account session at all (KAN-2192, the
 * whole of H2/B9: "no credential may ever be stored or used on an http://
 * origin"). The plain-HTTP printer address has to stay for the hotspot, setup
 * with no internet and `muon3d.local`, and anyone on the network can answer
 * for it or change the page. So there the page takes no password, holds no
 * token even in memory, and never makes or reads the browser's Iroh key:
 * account features are one link to the console (`controlUrl`). HTTPS and
 * loopback keep the session.
 */
export function cloudSessionAllowed (location: Pick<Location, 'protocol' | 'hostname'> | undefined = globalThis.location): boolean {
  // No page to judge: refuse. A gate does not pass what it cannot see.
  if (!location) return false
  return secureContext(location)
}

/** The console page that does what this page may not: `route` is a hash route such as `/account`. */
export function controlUrl (route = '/'): string {
  const base = (import.meta.env.VUE_MUON_CLOUD_URL as string | undefined)?.replace(/\/$/, '') || CONSOLE_ORIGINS[0]
  return `${base}/#${route.startsWith('/') ? route : `/${route}`}`
}

/** What every refused account call on a plain-HTTP page says. */
export const INSECURE_ORIGIN_MESSAGE = 'This page is not encrypted, so it cannot sign in to Muon3D. Open Muon Control to use your account.'

function refuseOnInsecureOrigin (): never {
  throw new CloudError(INSECURE_ORIGIN_MESSAGE, 0, 'insecure_origin')
}

// The only console calls a plain-HTTP page makes: the two that need no
// account and carry nothing of the person's. An allow-list, so a route added
// later is refused there until somebody decides it is safe.
const INSECURE_ORIGIN_CALLS: readonly string[] = ['GET /v1/config', 'GET /v1/links/nearby']

// Tokens of a page that may hold a session but not persist it (a printer's
// secure address, KAN-2198): they last as long as the page.
const memoryTokens = new Map<string, string>()

/**
 * KAN-9666: this load could not learn whether the console has the cookie session (the capabilities question timed
 * out, and this browser has never seen it say yes), so it is in the legacy mode only by default. A pair issued on such
 * a load must not be written to localStorage: if the console does have the BFF, that would leave a readable token
 * behind. `memoryLoad` latches at the first write of a pair when none is stored: the pair then lives in memory for
 * this load only (as on a printer's secure address), and the next load asks again. A pair already stored keeps being
 * kept as before, since its rotations must be saved.
 */
let unconfirmedLoad = false
let memoryLoad = false

function readTokenStorage (key: string): string | null {
  // The cookie session has no token to read (KAN-9666).
  if (cookieMode()) return null
  if (!cloudSessionAllowed()) return null
  if (!cloudTokensPersist() || memoryLoad) return memoryTokens.get(key) ?? null
  return readStorage(key)
}

function writeTokenStorage (key: string, value: string | null) {
  // The cookie session never writes a token, whoever asks (KAN-9666). Clearing is the migration's own (below).
  if (cookieMode()) return
  // Not allowed: the token is dropped, not kept in memory. Nothing to read
  // means nothing for injected script to take.
  if (!cloudSessionAllowed()) return
  if (unconfirmedLoad && !memoryLoad && value !== null && cloudTokensPersist() && readStorage(TOKEN_KEY) === null && readStorage(REFRESH_KEY) === null) memoryLoad = true
  if (!cloudTokensPersist() || memoryLoad) {
    if (value === null) memoryTokens.delete(key)
    else memoryTokens.set(key, value)
    return
  }
  writeStorage(key, value)
}

// Migration: an older build stored the pair in localStorage on this origin.
// Remove it on first load so it cannot be read later.
try {
  if (!cloudTokensPersist()) {
    localStorage.removeItem(TOKEN_KEY)
    localStorage.removeItem(REFRESH_KEY)
  }
} catch {
  // No storage: nothing to clear.
}

export function storedToken (): string | null {
  return readTokenStorage(TOKEN_KEY)
}

export function storeToken (token: string | null) {
  writeTokenStorage(TOKEN_KEY, token)
  if (token === null) clearDeletion()
}

export function storedRefreshToken (): string | null {
  return readTokenStorage(REFRESH_KEY)
}

export function storeRefreshToken (token: string | null) {
  // A new session (or none) starts with no refresh backoff: a sign-out and
  // sign-in must not inherit the old session's wait.
  if (token !== readTokenStorage(REFRESH_KEY)) resetRefreshBackoff()
  writeTokenStorage(REFRESH_KEY, token)
}

// ---- The cookie session (KAN-9666) ----------------------------------------------------------------------------------
// Where the console serves this page and has its BFF on, the session is an HttpOnly cookie (session.ts). The page
// holds no token: `storedToken()` answers null, nothing is written to storage, and a call carries no Authorization
// header (the browser sends the cookie; an unsafe method adds `X-Muon-CSRF: 1`).

/** What the console's `GET /bff/capabilities` is given before the page gives up and signs in the old way. */
export const CAPABILITIES_TIMEOUT_MS = 2500

const CSRF_HEADER = 'x-muon-csrf'

/** Whether this page could use the cookie session at all: a hosted console origin, which is also where the console is. */
export function cookieModeEligible (location: Pick<Location, 'origin' | 'protocol' | 'hostname'> = window.location): boolean {
  if (isPrinterSecureOrigin(location)) return false
  const e2e = e2eOrigin()
  if (!CONSOLE_ORIGINS.includes(location.origin) && !(e2e !== '' && location.origin === e2e)) return false
  return cloudSessionAllowed(location) && cloudBaseUrl() === location.origin
}

let capabilities: Promise<boolean> | null = null

/**
 * A non-secret mark (not a credential) that this browser has seen the console answer `cookie_session: true`. Once it is
 * there, a capabilities question that gets no answer (a timeout, a network error, a 5xx) must not send the page back
 * to the legacy `/token` flow: that is the downgrade an attacker who can drop one request would want. Only an explicit
 * answer that the console has it off (a 404, or a 200 without `cookie_session: true`) clears it.
 */
export const BFF_SEEN_KEY = 'muon.cloud.bff'

/** The waits between asks while the capabilities could not be answered and the mark says the console has the cookie session. */
export const CAPABILITIES_RETRY_MS = [2000, 5000, 15000, 60000]

type CapabilitiesAnswer = 'yes' | 'no' | 'unknown'

async function askCapabilities (): Promise<CapabilitiesAnswer> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), CAPABILITIES_TIMEOUT_MS)
  try {
    const response = await fetch(`${window.location.origin}/bff/capabilities`, {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { accept: 'application/json' },
      signal: controller.signal
    })
    if (response.status === 404) return 'no'
    if (response.status !== 200) return 'unknown'
    let body: { cookie_session?: unknown } | null
    try {
      body = await response.json() as { cookie_session?: unknown } | null
    } catch {
      // A 200 that is not JSON (a captive portal, a proxy's page) is not the console speaking.
      return 'unknown'
    }
    return body?.cookie_session === true ? 'yes' : 'no'
  } catch {
    return 'unknown'
  } finally {
    clearTimeout(timer)
  }
}

let capabilitiesRetry: ReturnType<typeof setTimeout> | null = null

function retryCapabilities (attempt: number) {
  if (capabilitiesRetry !== null) return
  capabilitiesRetry = setTimeout(() => {
    capabilitiesRetry = null
    askCapabilities().then((answer) => {
      if (answer === 'yes') return
      if (answer === 'no') {
        // The console really turned it off: the mark goes. A tab that has a cookie session keeps it until it ends.
        writeStorage(BFF_SEEN_KEY, null)
        if (!cookieSignedIn()) setCookieMode(false)
        return
      }
      retryCapabilities(attempt + 1)
    }).catch(() => retryCapabilities(attempt + 1))
  }, CAPABILITIES_RETRY_MS[Math.min(attempt, CAPABILITIES_RETRY_MS.length - 1)])
}

/**
 * Asks the console once per page load whether it speaks the cookie session. Only on an eligible origin; anywhere
 * else the page signs in the old way. `200 {"cookie_session": true}` turns the cookie mode on and leaves the BFF mark.
 * A 404 or a 200 without it is the console saying no: the old way, and the mark is cleared. No answer (a timeout,
 * a network error, a 5xx, a page that is not JSON) is the old way only for a browser that never saw the console say
 * yes; with the mark set it stays in the cookie mode, signed out until the console answers, and asks again on a
 * backoff (never `/token`). Never rejects, and gives up on one ask after `CAPABILITIES_TIMEOUT_MS`.
 */
export function ensureCookieMode (): Promise<boolean> {
  if (!capabilities) {
    capabilities = (async () => {
      if (!cookieModeEligible()) return false
      const answer = await askCapabilities()
      if (answer === 'yes') {
        writeStorage(BFF_SEEN_KEY, '1')
        return true
      }
      if (answer === 'no') {
        writeStorage(BFF_SEEN_KEY, null)
        return false
      }
      if (readStorage(BFF_SEEN_KEY) === '1') {
        retryCapabilities(0)
        return true
      }
      // Unanswered and never seen: this load is legacy, but writes no new pair to storage (see `memoryLoad`).
      unconfirmedLoad = true
      return false
    })().then((enabled) => {
      setCookieMode(enabled)
      if (enabled) removeLegacyTokenKeys()
      return enabled
    })
  }
  return capabilities
}

/** For tests: ask again. */
export function resetCapabilities (): void {
  capabilities = null
  unconfirmedLoad = false
  memoryLoad = false
  memoryTokens.clear()
  if (capabilitiesRetry !== null) clearTimeout(capabilitiesRetry)
  capabilitiesRetry = null
}

let started: Promise<void> | null = null

/** How long the page start waits on `GET /v1/me` for a cookie session (the capabilities have `CAPABILITIES_TIMEOUT_MS`). */
export const COOKIE_PROBE_TIMEOUT_MS = 1500

/**
 * The most the page start (capabilities, then the `/v1/me` probe) can wait: one ask of each, no retries, no refresh.
 * main.ts starts the app when this has passed even if the promise has not settled, so mounting never waits longer, and
 * `initCloud` waits for the same promise (bounded by the same two timeouts). 2.5 s + 1.5 s = 4 s.
 */
export const COOKIE_START_BOUND_MS = CAPABILITIES_TIMEOUT_MS + COOKIE_PROBE_TIMEOUT_MS

/**
 * Page start for the cookie mode (KAN-9666): the capabilities (once), and, where they say yes, whether this browser
 * already holds a cookie session (`GET /v1/me`, no refresh, no retry), so a load does not make a trip to accounts
 * for a person who is signed in. Only the hosted console origins ever ask anything; every other page resolves at once.
 * At most `COOKIE_START_BOUND_MS`.
 */
export function startCloudSession (): Promise<void> {
  if (!started) {
    started = (async () => {
      if (!await ensureCookieMode()) return
      try {
        const me = await request<MeAnswer>('GET', '/v1/me', undefined, null, false, undefined, COOKIE_PROBE_TIMEOUT_MS)
        if (!cookieSignedIn() && me.account?.id) markCookieSignedIn(me.account)
      } catch { /* no cookie session (401), or the console could not be reached: signed out for now */ }
    })()
  }
  return started
}

/** The page start, if it has begun (main.ts begins it); null otherwise. Lets `initCloud` wait for it without starting it. */
export function pendingCloudStart (): Promise<void> | null {
  return started
}

/** For tests: start again. */
export function resetCloudSessionStart (): void {
  started = null
  resetCookieRenewBackoff()
  resetCapabilities()
}

/** Whether any legacy token key sits in this browser's storage (a session from before the cookie). */
export function hasLegacyTokenKeys (): boolean {
  return readStorage(TOKEN_KEY) !== null || readStorage(REFRESH_KEY) !== null
}

/**
 * The migration's end (KAN-9666): the old pair is deleted, whatever came of the silent sign-in. It is NOT revoked
 * with `POST /v1/auth/sign-out`: for a session `POST /token` issued that ends the browser session it came from and
 * every session issued from it (muon-console `auth::sign_out`), which would end the cookie session just made, whose
 * parent is that same browser session. The old pair is deleted from storage here; the console ends that browser's legacy `fluidd` sessions when it creates the cookie session (muon-link-cloud #311), so it is revoked server-side, not left to age out.
 */
export function removeLegacyTokenKeys (): void {
  writeStorage(TOKEN_KEY, null)
  writeStorage(REFRESH_KEY, null)
}

/**
 * What identity guards compare. The stored token in the legacy mode (a rotation is a change, as before); `gen:<n>` in
 * the cookie mode while this tab is signed in, which changes with every sign-in, re-authentication and sign-out;
 * null when there is no session. Never send it: it is not a credential.
 */
export function sessionStamp (): string | null {
  if (cookieMode()) return cookieSignedIn() ? `${STAMP_PREFIX}${sessionGeneration()}` : null
  return storedToken()
}

/** Whether this tab has a session: the cookie's, or a stored token. */
export function hasSession (): boolean {
  return cookieMode() ? cookieSignedIn() : storedToken() !== null
}

/** The headers a call to the console carries in the cookie mode: the CSRF mark, no Authorization. */
export function cloudHeaders (): Record<string, string> {
  return cookieMode() ? { [CSRF_HEADER]: '1' } : {}
}

/** The cookie mode says so on every call (the browser's default for a same-origin fetch, stated); other modes add nothing. */
export function sameOriginCredentials (): { credentials?: RequestCredentials } {
  return cookieMode() ? { credentials: 'same-origin' } : {}
}

/** The bearer to send for `token` (a stamp is not one): null in the cookie mode and for no token. */
export function bearerFor (token: string | null | undefined): string | null {
  return token && !isStamp(token) ? token : null
}

/** A session was made here by the cookie exchange: the generation moves, the other tabs are told. */
export function adoptCookieSession (account: CloudAccount | null): void {
  markCookieSignedIn(account)
  announceToOtherTabs('session-changed')
}

/** The cookie session ended in this tab. `tell`: also the others (an explicit sign-out, a session the console ended). */
export function endCookieSession (tell = false): void {
  markCookieSignedOut()
  if (tell) announceToOtherTabs('signed-out')
}

/**
 * `POST /bff/session`: the central login's code, exchanged for the cookie. The body is exactly the three strings the
 * console takes; the answer is the account and the session's ends. No token comes back and none is kept.
 */
export interface BffSession {
  account: CloudAccount;
  expires_at: number;
  idle_expires_at: number;
}

export async function bffSession (code: string, verifier: string, redirect: string, signal?: AbortSignal): Promise<BffSession> {
  if (!cookieMode()) throw new CloudError('The cookie session is not on.', 0, 'not_cookie_mode')
  let response: Response
  try {
    response = await fetch(`${window.location.origin}/bff/session`, {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'content-type': 'application/json', ...cloudHeaders() },
      body: JSON.stringify({ code, code_verifier: verifier, redirect_uri: redirect }),
      signal
    })
  } catch {
    noteCloudUnreachable()
    throw new CloudError('The Muon3D service could not be reached.', 0)
  }
  noteCloudReached()
  let data: any = {}
  try {
    data = await response.json()
  } catch { /* an answer with no JSON: treated by its status below */ }
  if (!response.ok || !data || typeof data.account?.id !== 'string') {
    throw new CloudError(typeof data?.error === 'string' ? data.error : `The Muon3D service answered ${response.status}.`, response.status, typeof data?.code === 'string' ? data.code : undefined, data ?? {})
  }
  return data as BffSession
}

/** `POST /bff/logout`: the console ends the cookie session and expires the cookie. Best effort: never throws. */
export async function bffLogout (): Promise<void> {
  if (!cookieMode()) return
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), CAPABILITIES_TIMEOUT_MS * 2)
  try {
    await fetch(`${window.location.origin}/bff/logout`, {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: cloudHeaders(),
      signal: controller.signal
    })
  } catch { /* the accounts logout that follows ends the browser session, and the cookie session with it */ } finally {
    clearTimeout(timer)
  }
}

/**
 * What a 401 in the cookie mode tries before the session is given up: the central login's silent
 * `/authorize?prompt=none` and `POST /bff/session` (centralLogin.ts). True when it made a new session.
 */
let cookieRecovery: (() => Promise<boolean>) | null = null

export function setCookieRecovery (recover: (() => Promise<boolean>) | null) {
  cookieRecovery = recover
}

/**
 * `POST /token` (RFC 6749, form-encoded). A failure is OAuth's
 * `{error, error_description}`, not the API's sentence shape.
 */
async function tokenRequest (form: Record<string, string>, signal?: AbortSignal): Promise<TokenSession> {
  // KAN-2192: a code or a refresh token is a credential; none leaves a plain-HTTP page.
  if (!cloudSessionAllowed()) refuseOnInsecureOrigin()
  let response: Response
  try {
    response = await fetch(`${authServerUrl()}/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(form).toString(),
      signal
    })
  } catch {
    noteCloudUnreachable()
    throw new CloudError('The Muon3D service could not be reached.', 0)
  }
  let data: any = {}
  try {
    data = await response.json()
  } catch {
    throw new CloudError('The Muon3D service sent an unreadable answer.', response.status)
  }
  noteCloudReached()
  if (!response.ok || typeof data.access_token !== 'string') {
    // KAN-2509: a refused refresh of an ended session says why (`reason`, the console's wire string).
    const body = typeof data.reason === 'string' ? { reason: data.reason } : {}
    throw new CloudError(data.error_description ?? data.error ?? `The Muon3D service answered ${response.status}.`, response.status, data.error, body, retryAfterOf(response))
  }
  return data as TokenSession
}

/** A `Retry-After` header (seconds, or an HTTP date) in milliseconds; undefined when absent or unreadable. */
export function retryAfterOf (response: Response, now = Date.now()): number | undefined {
  const raw = response.headers?.get?.('retry-after')
  if (!raw) return undefined
  const text = raw.trim()
  if (/^\d+$/.test(text)) return Number(text) * 1000
  const at = Date.parse(text)
  return Number.isNaN(at) ? undefined : Math.max(0, at - now)
}

/** The first wait after a refresh the console could not take now, doubling per failure to the cap. */
export const REFRESH_BACKOFF_BASE_MS = 2000
export const REFRESH_BACKOFF_CAP_MS = 5 * 60 * 1000
/** The longest `Retry-After` believed. */
export const REFRESH_RETRY_AFTER_CAP_MS = 15 * 60 * 1000

let refreshNotBefore = 0
let refreshBackoffs = 0

/** For tests: forget any refresh backoff. */
export function resetRefreshBackoff () {
  refreshNotBefore = 0
  refreshBackoffs = 0
}

/**
 * A refresh answer that says nothing about the session: the rate limit (429)
 * or the console failing (5xx). The session is kept and the next refresh
 * waits: the console's `Retry-After` if it sent one, else 2 s doubling to 5 min.
 */
function isTransientRefusal (error: unknown): error is CloudError {
  return error instanceof CloudError && (error.status === 429 || error.status >= 500)
}

function backOffRefresh (error: CloudError) {
  // A Retry-After of 0 or a date in the past still waits the base step, so a
  // console that keeps answering 429 is not asked again on every call.
  const wait = error.retryAfterMs !== undefined
    ? Math.max(REFRESH_BACKOFF_BASE_MS, Math.min(error.retryAfterMs, REFRESH_RETRY_AFTER_CAP_MS))
    : Math.min(REFRESH_BACKOFF_CAP_MS, REFRESH_BACKOFF_BASE_MS * 2 ** refreshBackoffs)
  refreshBackoffs += 1
  refreshNotBefore = Date.now() + wait
}

/** What a refresh came to: a new pair, a refusal (the session is over), or no answer (it is not). */
export type RefreshOutcome = 'ok' | 'refused' | 'unreachable'

let refreshing: Promise<RefreshOutcome> | null = null

/** The lock and channel name every tab of this origin shares. */
const REFRESH_LOCK = 'muon.cloud.refresh'
/** The longest a `/token` refresh may take. A hung one must not hold every tab. */
export const REFRESH_TIMEOUT_MS = 10000
/** How long a fallback holder is believed without a release: the refresh timeout and some margin. */
const HOLD_MS = REFRESH_TIMEOUT_MS + 3000
/** Time for other tabs' claims to arrive before the fallback decides who is first. */
const CLAIM_SETTLE_MS = 50

/**
 * What to try when the console refuses a refresh, before the session is
 * dropped: the central login registers a silent `/authorize?prompt=none`
 * check. `failedRefresh` is the refresh token that was refused; the check
 * stores nothing unless that is still the stored one. True when it stored a
 * new pair.
 */
let recoverSession: ((failedRefresh: string) => Promise<boolean>) | null = null

/**
 * KAN-1389: a call the console refused (the refresh and the silent sign-in both failed) ends the session whoever made
 * it, not only the printer poll. For `request` below that is the `refused` hook of a refresh the console refused
 * (SessionHooks), which state.ts answers with its one refused-session path. A session with no refresh token (a
 * printer's own address) is not ended by a refused `request`: the printer list poll ends it, and a Bluetooth open
 * that a 401 on the grant call meets must still go on (KAN-1396). The account client calls this for its own
 * refused refresh.
 *
 * Ends the session only if it is still the one `sent` belongs to: a refusal that lands after a sign-out and a new
 * sign-in belongs to the previous account and must not end the new one (KAN-2249). Tokens already cleared by the
 * refresh count as still ours.
 */
export function sessionRefused (sent: string, reason?: string) {
  const now = sessionStamp()
  if (now !== null && now !== sent) return
  try { sessionHooks.refused?.(reason) } catch { /* the caller's own refusal is raised either way */ }
}

export function setSessionRecovery (recover: ((failedRefresh: string) => Promise<boolean>) | null) {
  recoverSession = recover
}

/**
 * What the session's owner (state.ts) does when this module changes the session on its own, so the account is
 * announced (account-events.ts) before the tokens change, with no import of state.ts from here:
 *
 * - `recovered`: a refused refresh was recovered into a new pair. Resolves false when that pair is not a session the
 *   owner can keep (the account could not be checked), and the refresh is then refused.
 * - `refused`: the refresh was refused for good and the tokens are about to be cleared.
 */
export interface SessionHooks {
  recovered?: () => Promise<boolean>;
  /** `reason`: why the console ended the session, when its refusal said (KAN-2509). */
  refused?: (reason?: string) => void;
  /** The stored token is one /me has not confirmed for the account on screen: ask now (state.ts reconcileStoredSession). */
  check?: () => void;
}

/** A token was stored here for the same account (a refresh, a re-keyed session): carry the confirmation to it, or ask. */
export function carryConfirmation (before: string | null, next: string) {
  rotateConfirmed(before, next)
  if (confirmedAccountId(next) === null) sessionHooks.check?.()
}

let sessionHooks: SessionHooks = {}

export function setSessionHooks (hooks: SessionHooks) {
  sessionHooks = hooks
}

/**
 * Runs `work` with no other tab of this origin refreshing: a refresh token
 * used twice ends its session, and the tokens sit in localStorage that every
 * tab shares. `navigator.locks` where there is one; else a BroadcastChannel
 * queue (`channelLock`).
 */
export async function withRefreshLock<T> (work: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== 'undefined' ? (navigator as any).locks : undefined
  if (locks && typeof locks.request === 'function') {
    return locks.request(REFRESH_LOCK, work) as Promise<T>
  }
  if (typeof BroadcastChannel === 'undefined') return work()
  return channelLock(work)
}

/**
 * The fallback for a browser without `navigator.locks`. Each tab announces a
 * claim with an id that sorts by time; the lowest live id holds. A claim is
 * answered once, with a `present` that nobody answers, so there is no
 * exchange to loop. A tab waits only for lower ids, each of which ends with a
 * `release` or, if its tab died, expires after HOLD_MS; so waiters run one
 * after another, and each re-reads the stored pair in `work`.
 */
async function channelLock<T> (work: () => Promise<T>): Promise<T> {
  const channel = new BroadcastChannel(REFRESH_LOCK)
  const id = `${Date.now().toString(36).padStart(10, '0')}-${Math.random().toString(36).slice(2)}`
  const others = new Map<string, number>()
  let wake: (() => void) | null = null
  channel.onmessage = (event: MessageEvent) => {
    const message = event.data as { type?: string, id?: string } | null
    if (!message || typeof message.id !== 'string' || message.id === id) return
    if (message.type === 'claim') {
      if (!others.has(message.id)) channel.postMessage({ type: 'present', id })
      others.set(message.id, Date.now() + HOLD_MS)
    } else if (message.type === 'present') {
      if (!others.has(message.id)) others.set(message.id, Date.now() + HOLD_MS)
    } else if (message.type === 'release') {
      others.delete(message.id)
    }
    wake?.()
  }
  try {
    channel.postMessage({ type: 'claim', id })
    await new Promise(resolve => setTimeout(resolve, CLAIM_SETTLE_MS))
    for (;;) {
      const now = Date.now()
      let soonest = Infinity
      let blocked = false
      for (const [other, expires] of others) {
        if (expires <= now) others.delete(other)
        else if (other < id) {
          blocked = true
          soonest = Math.min(soonest, expires)
        }
      }
      if (!blocked) break
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, Math.max(0, soonest - now))
        wake = () => { clearTimeout(timer); resolve() }
      })
      wake = null
    }
    return await work()
  } finally {
    channel.postMessage({ type: 'release', id })
    channel.close()
  }
}

/**
 * Swaps the stored refresh token for a new pair, once at a time across every
 * tab: a refresh token used twice ends its session, so two requests (here or
 * in another tab) that both met a 401 must share one refresh. Under the lock
 * the stored pair is read again; if another tab already rotated it, that new
 * pair is used and nothing is spent. When the console refuses, a silent
 * sign-in is tried once before both tokens are dropped, and only if the
 * refused token is still the stored one (a sign-out or a new sign-in since
 * leaves storage alone). A console that cannot be reached, or is too slow,
 * leaves the session as it is: `'unreachable'`.
 */
export function refreshOutcome (): Promise<RefreshOutcome> {
  if (cookieMode()) return cookieRefreshOutcome()
  const refreshToken = storedRefreshToken()
  if (!refreshToken) return Promise.resolve('refused')
  // Backing off after a 429 or a 5xx: the session stands, ask again later.
  if (!refreshing && Date.now() < refreshNotBefore) return Promise.resolve('unreachable')
  if (!refreshing) {
    refreshing = withRefreshLock(async (): Promise<RefreshOutcome> => {
      const current = storedRefreshToken()
      if (current !== refreshToken) {
        // Rotated by another tab while this one waited for the lock, or signed out.
        return current !== null && storedToken() !== null ? 'ok' : 'refused'
      }
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), REFRESH_TIMEOUT_MS)
      try {
        const session = await tokenRequest({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: clientId() }, controller.signal)
        if (storedRefreshToken() !== refreshToken) return storedToken() !== null && storedRefreshToken() !== null ? 'ok' : 'refused'
        const before = storedToken()
        storeToken(session.access_token)
        carryConfirmation(before, session.access_token)
        storeRefreshToken(session.refresh_token)
        resetRefreshBackoff()
        return 'ok'
      } catch (error) {
        // Not reaching the console says nothing about the session. Nor does
        // a rate limit or a console error: only a refusal ends it (KAN-1472).
        if (error instanceof CloudError && error.status === 0) return 'unreachable'
        if (isTransientRefusal(error)) {
          backOffRefresh(error)
          return 'unreachable'
        }
        try {
          if (recoverSession && storedRefreshToken() === refreshToken && await recoverSession(refreshToken)) {
            // The new pair may belong to another account: the owner checks, and announces a change.
            if (!sessionHooks.recovered || await sessionHooks.recovered()) return 'ok'
            return 'refused'
          }
        } catch { /* fall through to dropping */ }
        if (storedRefreshToken() === refreshToken) {
          // Announced first, so whoever answers for the account hears of it before the token goes.
          try { sessionHooks.refused?.(refusalReason(error)) } catch { /* the tokens are cleared below either way */ }
          storeToken(null)
          storeRefreshToken(null)
        }
        return 'refused'
      } finally {
        clearTimeout(timer)
      }
    })
      .catch((): RefreshOutcome => 'unreachable')
      .finally(() => { refreshing = null })
  }
  return refreshing
}

/**
 * The cookie mode's answer to a 401 (KAN-9666): the session ended (idle, absolute, revoked) or this tab never had
 * one. Once per burst: calls that overlap share one run, and tabs queue on the same lock as the legacy refresh. Under
 * the lock `GET /v1/me` is asked first, because another tab may have made a new cookie while this one waited. If it
 * has not, the silent `prompt=none` sign-in and `POST /bff/session` (the recovery) make one. When that fails the
 * session is over: announced first (the owner hears of it before anything is cleared), then forgotten.
 */
/** The first wait before another silent sign-in after the console refused a cookie it had just issued; doubles to the cap. */
export const COOKIE_RENEW_BACKOFF_MS = 30_000
export const COOKIE_RENEW_BACKOFF_CAP_MS = 5 * 60_000

let cookieRenewNotBefore = 0
let cookieRenewRefusals = 0
/** The stamp of the session the last silent sign-in made, to tell a refusal of that cookie from an older one's. */
let renewedStamp: string | null = null

/** For tests: forget the wait. */
export function resetCookieRenewBackoff (): void {
  cookieRenewNotBefore = 0
  cookieRenewRefusals = 0
  renewedStamp = null
}

function cookieRenewalRefused () {
  cookieRenewNotBefore = Date.now() + Math.min(COOKIE_RENEW_BACKOFF_CAP_MS, COOKIE_RENEW_BACKOFF_MS * 2 ** cookieRenewRefusals)
  cookieRenewRefusals += 1
}

function cookieSessionWorked () {
  cookieRenewNotBefore = 0
  cookieRenewRefusals = 0
}

function cookieRefreshOutcome (): Promise<RefreshOutcome> {
  const stamp = sessionStamp()
  if (!stamp) return Promise.resolve('refused')
  // The console refused a cookie it had just issued: no silent sign-in on every action while it does. The session is
  // not ended by this (the answer is the request's own 401); it is asked again after the wait.
  if (!refreshing && Date.now() < cookieRenewNotBefore) return Promise.resolve('refused')
  if (!refreshing) {
    refreshing = withRefreshLock(async (): Promise<RefreshOutcome> => {
      // Renewed or ended by another call of this tab while this one waited.
      const now = sessionStamp()
      if (now !== stamp) return now !== null ? 'ok' : 'refused'
      try {
        await request<MeAnswer>('GET', '/v1/me', undefined, null, false, undefined, REFRESH_TIMEOUT_MS)
        // The cookie works now (another tab made it): the same session as far as this tab can tell.
        return 'ok'
      } catch (error) {
        if (!(error instanceof CloudError)) return 'unreachable'
        // No answer, a rate limit or the console failing says nothing about the session.
        if (error.status === 0 || error.status === 429 || error.status >= 500) return 'unreachable'
        // Any other answer but 401 (a 403 deletion pending) was given to a session the console knows.
        if (error.status !== 401) return 'ok'
      }
      let recovered = false
      try {
        recovered = cookieRecovery ? await cookieRecovery() : false
      } catch { /* falls through to ending the session */ }
      if (recovered && sessionStamp() !== stamp) {
        // The new session may be another account's: the owner checks, and announces a change.
        renewedStamp = sessionStamp()
        try {
          if (!sessionHooks.recovered || await sessionHooks.recovered()) return 'ok'
        } catch { /* ended below */ }
        return 'refused'
      }
      if (sessionStamp() === stamp) {
        try { sessionHooks.refused?.() } catch { /* the session is cleared below either way */ }
        endCookieSession(true)
      }
      return 'refused'
    })
      .catch((): RefreshOutcome => 'unreachable')
      .finally(() => { refreshing = null })
  }
  return refreshing
}

/** The `reason` a refused refresh carried (KAN-2509), if any. */
function refusalReason (error: unknown): string | undefined {
  return error instanceof CloudError && typeof error.body.reason === 'string' ? error.body.reason : undefined
}

/** `refreshOutcome` as a yes or no: whether there is a fresh pair to use. */
export async function refreshSession (): Promise<boolean> {
  return (await refreshOutcome()) === 'ok'
}

/**
 * `stillMine`, when given, is asked before a 401 is retried with another token: a request made for one account must
 * never be sent again with the next account's (KAN-2249: a layout PUT in flight across a sign-out).
 */
/** A console that never answers (no internet behind a hotspot) must not hang the caller; callers may ask for less. */
const CLOUD_REQUEST_TIMEOUT_MS = 12_000

async function request<T> (
  method: string, path: string, body?: unknown, token: string | null = sessionStamp(),
  retry = true, stillMine?: () => boolean, timeoutMs: number = CLOUD_REQUEST_TIMEOUT_MS
): Promise<T> {
  // KAN-2192: no bearer and no password leaves a plain-HTTP page, whoever asks.
  if (!cloudSessionAllowed() && (token || !INSECURE_ORIGIN_CALLS.includes(`${method} ${path}`))) refuseOnInsecureOrigin()
  const startedAt = deletionRevision()
  const headers: Record<string, string> = {}
  // The cookie mode sends no Authorization header (a stamp is not a credential); a real token passed on purpose still is one.
  const bearer = bearerFor(token)
  if (bearer) headers.authorization = `Bearer ${bearer}`
  else Object.assign(headers, cloudHeaders())
  if (body !== undefined) headers['content-type'] = 'application/json'
  let response: Response
  // A request that hangs (offline hotspot, a captive network) is the same as one that cannot connect: status 0.
  const controller = timeoutMs ? new AbortController() : null
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null
  try {
    response = await fetch(`${cloudBaseUrl()}${path}`, {
      method,
      headers,
      ...sameOriginCredentials(),
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller?.signal
    })
  } catch {
    noteCloudUnreachable()
    throw new CloudError('The Muon3D service could not be reached.', 0)
  } finally {
    if (timer !== null) clearTimeout(timer)
  }
  noteCloudReached()
  // A central-login access token lasts 15 minutes. Refresh once and retry;
  // only for the stored session, never for a token passed in.
  if (response.status === 401 && retry && token !== null && (!stillMine || stillMine())) {
    // Another request may already have rotated the pair while this one's
    // response was in flight. Reuse that pair rather than refusing the late
    // response or spending the new refresh token again.
    const currentToken = sessionStamp()
    if (currentToken && token !== currentToken) {
      return request<T>(method, path, body, sessionStamp(), false, undefined, timeoutMs)
    }
    if (currentToken) {
      const outcome = await refreshOutcome()
      // Asked again: the account can change while the refresh is on its way.
      if (outcome === 'ok' && (!stillMine || stillMine())) return request<T>(method, path, body, sessionStamp(), false, undefined, timeoutMs)
      // The console did not answer: that is not a sign-out, so do not look like one.
      if (outcome === 'unreachable') throw new CloudError('The Muon3D service could not be reached.', 0)
    }
  }
  // A 401 to the cookie a silent sign-in made a moment ago: back off before the next one. Any success resets it.
  if (cookieMode() && token !== null && token === renewedStamp) {
    if (response.status === 401 && !retry) cookieRenewalRefused()
    else if (response.ok) cookieSessionWorked()
  }
  const text = await response.text()
  let data: any = {}
  try {
    data = text ? JSON.parse(text) : {}
  } catch {
    throw new CloudError('The Muon3D service sent an unreadable answer.', response.status)
  }
  if (!response.ok) {
    if (token !== null && token === sessionStamp()) observeDeletion(method, path, response.status, data, startedAt)
    const message = response.status === 403 && data.deletion_pending === true
      ? 'Your account is waiting to be deleted.'
      : data.error ?? `The Muon3D service answered ${response.status}.`
    throw new CloudError(message, response.status, undefined, data)
  }
  if (token !== null && token === sessionStamp()) observeDeletion(method, path, response.status, data, startedAt)
  return data as T
}

type MeAnswer = {
  account: CloudAccount;
  endpoint_id: string | null;
  session_id?: string | null;
  staff_role?: string | null;
  orgs?: MeOrgMembership[];
}

/**
 * KAN-2509: the id of the session this tab is signed in with, as `/v1/me` names it. It is stable across refresh
 * rotation and is not a secret; the live sign-out push uses it to tell a leftover of another account from this one's.
 * Kept with the account it was learned for.
 */
let knownSession: { accountId: string, id: string } | null = null

function noteSessionId (answer: MeAnswer): MeAnswer {
  // `staff_role` sits beside `account` on /v1/me; the account carries it from here on.
  if (answer.account && answer.staff_role !== undefined && answer.account.staff_role === undefined) answer.account.staff_role = answer.staff_role
  if (typeof answer.session_id === 'string' && answer.session_id && answer.account?.id) knownSession = { accountId: answer.account.id, id: answer.session_id }
  return answer
}

/** The session id learned for `accountId`, or null (not asked yet, or another account's). */
export function currentSessionId (accountId: string | null | undefined): string | null {
  return knownSession && accountId && knownSession.accountId === accountId ? knownSession.id : null
}

export function forgetSessionId () {
  knownSession = null
}

/** How long `/v1/me` may take before the console counts as unreachable (offline: a status 0 error, no toast). */
export const ME_TIMEOUT_MS = 8000

export const cloudApi = {
  config: async () => {
    const config = await request<CloudConfig>('GET', '/v1/config')
    rememberRelayUrl(config.relay_url)
    return config
  },
  signIn: (email: string, password: string) =>
    request<{ token: string, account: CloudAccount }>('POST', '/v1/auth/sign-in', { email, password }),
  /** The code that finishes a two-step sign-in: an authenticator code or a recovery code, with the `mfa_token` the password step answered. */
  signInCode: (mfaToken: string, code: string) =>
    request<{ token: string, account: CloudAccount }>('POST', '/v1/auth/mfa', { mfa_token: mfaToken, code }, null, false),
  signUp: (email: string, password: string, name: string, declaredAge?: number) =>
    request<{ token: string, account: CloudAccount }>('POST', '/v1/auth/sign-up', { email, password, name, declared_age: declaredAge }),
  signOut: () => request<{ ok: boolean }>('POST', '/v1/auth/sign-out'),
  me: async () => noteSessionId(await request<MeAnswer>('GET', '/v1/me', undefined, sessionStamp(), true, undefined, ME_TIMEOUT_MS)),
  /** `me` that never refreshes: for use while a refresh is itself in progress (it would wait for itself). */
  meWithoutRefresh: async () => noteSessionId(await request<MeAnswer>('GET', '/v1/me', undefined, sessionStamp(), false)),
  /**
   * A signed assertion of this account for another Muon3D service (the
   * model service's Library), which never sees the console session. It lives
   * minutes; `expires_at` is in seconds.
   */
  assertion: (audience: string) => {
    // Asked for the account signed in now. A 401 is retried only while that account is still the one signed in: the
    // retry uses whatever token is stored then, which after a switch is the next account's.
    const owner = currentAccount().id
    return request<{ assertion: string, expires_at: number }>('POST', '/v1/me/assertion', { audience }, sessionStamp(), true, () => owner !== null && currentAccount().id === owner)
  },
  registerEndpoint: (endpointId: string) =>
    request<{ endpoint_id: string }>('PUT', '/v1/me/endpoint', { endpoint_id: endpointId }),
  printers: () => request<{ printers: CloudPrinter[] }>('GET', '/v1/printers'),
  renamePrinter: (id: string, name: string) =>
    request<{ ok: boolean, name: string }>('PATCH', `/v1/printers/${id}`, { name }),
  /** The owner sets who finds the printer. `404` for anyone else, `400` for an unknown level. */
  setDiscovery: (id: string, level: DiscoveryLevel) =>
    request<{ ok: boolean, level: DiscoveryLevel }>('PUT', `/v1/printers/${id}/discovery`, { level }),
  notices: (limit = 50) =>
    request<{ notices: Notice[], unread: number, next: string | null }>('GET', `/v1/me/notices?limit=${limit}`),
  readNotice: (id: string) =>
    request<{ notice: Notice }>('POST', `/v1/me/notices/${encodeURIComponent(id)}/read`),
  unlinkPrinter: (id: string) => request<{ ok: boolean }>('DELETE', `/v1/printers/${id}`),
  access: (id: string) => request<AccessHandoff>('POST', `/v1/printers/${id}/access`),
  /** Claims the printer showing `code` on its screen. The code is the only way to link. */
  claim: (code: string) =>
    request<{ printer_id: string, name: string, state: LinkState, expires_at: number }>('POST', '/v1/links/claim', { code }),
  /** Asks a printer on this browser's network to show a link code. Links nothing by itself. */
  startLink: (printerId: string) => request<{ ok: boolean }>('POST', '/v1/links/start', { printer_id: printerId }),
  /** Printers on this browser's network, as the Muon3D service sees them. No sign-in needed. */
  nearby: () =>
    request<NearbyAnswer>('GET', '/v1/links/nearby'),
  /**
   * The same question over IPv6 (KAN-9651), best effort: `null` when this page has no IPv6 host to ask, a short
   * timeout, and it never touches the "service unreachable" state. A simple GET: no credentials, no custom headers, so no preflight (the console answers it with a wildcard origin).
   */
  nearby6: async (): Promise<NearbyAnswer | null> => {
    const base = nearbyV6BaseUrl()
    if (!base) return null
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), NEARBY_V6_TIMEOUT_MS)
    try {
      const response = await fetch(`${base}/v1/links/nearby`, { method: 'GET', credentials: 'omit', signal: controller.signal })
      if (!response.ok) return null
      const data = await response.json()
      return data && Array.isArray(data.printers) ? data as NearbyAnswer : null
    } finally {
      clearTimeout(timer)
    }
  },
  linkState: (id: string) => request<{ printer_id: string, state: LinkState }>('GET', `/v1/links/${id}`),
  getLayout: () => request<{ layout: any }>('GET', '/v1/fleet/layout'),
  putLayout: (layout: unknown, stillMine?: () => boolean) => request<{ ok: boolean }>('PUT', '/v1/fleet/layout', { layout }, sessionStamp(), true, stillMine),
  /** The central login's code exchange (`WEB-12`). */
  exchangeCode: (code: string, redirectUri: string, verifier: string, signal?: AbortSignal) =>
    tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, client_id: clientId(), code_verifier: verifier }, signal),
  /**
   * A single-use code that opens the console's browser session at
   * `/handoff`. Takes the token of a session that signed in here, which is
   * never a `/token` session (those get `403`).
   */
  handoff: (token: string) =>
    request<{ code: string, url: string, expires_at: number }>('POST', '/v1/handoff', undefined, token, false),
  /** Signs in with a password for a session that is not kept: the sign-in page hands it off. */
  signInFor: (email: string, password: string) =>
    request<{ token: string, account: CloudAccount }>('POST', '/v1/auth/sign-in', { email, password, device: 'Muon3D sign-in' }, null, false),
  signUpFor: (email: string, password: string, name: string, declaredAge?: number) =>
    request<{ token: string, account: CloudAccount }>('POST', '/v1/auth/sign-up', { email, password, name, declared_age: declaredAge, device: 'Muon3D sign-in' }, null, false),
  /** Joins with an invite link's code (AB-CON-1). */
  join: (code: string) => request<JoinAnswer>('POST', `/v1/links/join/${encodeURIComponent(code)}`),
  approval: (id: string) => request<{ approval: Approval }>('GET', `/v1/approvals/${encodeURIComponent(id)}`)
}

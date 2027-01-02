/**
 * The central login (`WEB-12`, muon-link-cloud#15, `crates/muon-console/src/
 * http.rs` "The central login"), from Fluidd's side.
 *
 * Only where the console serves this page: its client registration names the
 * console's own origin as the redirect URI, so a Fluidd served by a printer
 * keeps signing in with a password as before.
 *
 * 1. With no session, a same-origin fetch follows `/authorize?prompt=none`
 *    once per tab, alongside app initialization. Its final URL carries a
 *    code or `login_required`; the fetched HTML is never executed. The
 *    current document stays visible. Explicit sign-in still navigates.
 *    Through accounts, which is another origin, a hidden frame without
 *    scripts asks instead (`checkAccountsSession`, KAN-13770).
 * 2. Back at the redirect URI, the `code` is exchanged at `POST /token` with
 *    the verifier. `state` must be the one this tab sent, and `iss` (RFC 9207)
 *    an accepted issuer: either console name for legacy sign-in (KAN-414), plus the accounts issuer when
 *    that console is a production one (KAN-9845), or the accounts issuer and configured console during the
 *    cut-over.
 * 3. Signing out is a form post to `/logout`, which ends the browser session
 *    and every session issued from it, and loads each surface's front-channel
 *    logout page. Fluidd's is `auth/logout.html`.
 *
 * The console's own sign-in page, which `/authorize` sends a browser to with
 * `continue`, is `views/SignIn.vue`; `safeContinue` below is its guard.
 */
import { CONSOLE_ORIGINS, adoptCookieSession, authServerUrl, bffSession, clientId, cloudApi, cloudBaseUrl, cloudSessionAllowed, hasSession, sameConsole, sessionStamp, setCookieRecovery, setSessionRecovery, storedRefreshToken, storeRefreshToken, storeToken } from './api'
import { cookieMode } from './session'
import { challengeFor, newState, newVerifier } from '@/services/oauth/pkce'
import { buildAuthorizeUrl } from '@/services/oauth/url'
import { refreshServiceWorker } from '@/util/service-worker-update'
import { isPrinterSecureOrigin } from '@/services/secure-origin'
import { ACCOUNTS_ORIGIN, accountsOrigin, accountsSignInEnabled } from './accounts'
import { readSignedOut } from '@/services/account/signed-out-note'
import { PRODUCT_FULL } from '@/services/suite/product-name'

const PENDING_KEY = 'muon.cloud.authorize'
const SILENT_KEY = 'muon.cloud.silent'
/** When this tab last came back from `/authorize` with a code: a number, nothing of the account. */
const RETURNED_KEY = 'muon.cloud.returned'
// Explicit sign-in/out supersedes any asynchronous silent check in flight.
let signInRevision = 0

/** What a tab remembers across the trip to `/authorize`. */
interface Pending {
  state: string;
  verifier: string;
  /** The address on this page to come back to, such as `/join?code=...`. */
  returnTo: string;
  silent: boolean;
}

export type CallbackResult =
  | { outcome: 'none' }
  | { outcome: 'code', code: string, verifier: string, returnTo: string }
  /** `prompt=none` found no browser session: show "Sign in". */
  | { outcome: 'signed_out', returnTo: string }
  | { outcome: 'error', message: string, returnTo: string }

function session (): Storage | null {
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

/** Whether this page signs in through the central login: the console serves it. */
export function centralLoginEnabled (location: Pick<Location, 'origin' | 'protocol' | 'hostname'> = window.location): boolean {
  // KAN-7197: signing in through accounts.muon3d.com (flag and exact-origin gated; never a printer's address).
  if (accountsSignInEnabled(location)) return cloudSessionAllowed(location)
  // A printer's own secure address signs in through the console as the
  // `printer-local` client (KAN-2198); its redirect URI is that address.
  // Only to a real console: with none configured the base URL is the printer itself.
  if (isPrinterSecureOrigin(location)) return CONSOLE_ORIGINS.includes(cloudBaseUrl())
  if (cloudBaseUrl() !== location.origin) return false
  return cloudSessionAllowed(location)
}

/** Whether the console itself serves this page, for screens that only make sense there (not the printer origin). */
export function consoleServesPage (location: Pick<Location, 'origin' | 'protocol' | 'hostname'> = window.location): boolean {
  return !isPrinterSecureOrigin(location) && cloudBaseUrl() === location.origin && cloudSessionAllowed(location)
}

/** The registered redirect URI: the console's root, where Fluidd is served. */
export function redirectUri (origin: string = window.location.origin): string {
  return `${origin}/`
}

export function authorizeUrl (base: string, params: { redirectUri: string, challenge: string, state: string, silent: boolean }): string {
  return buildAuthorizeUrl(base, { ...params, clientId: clientId() })
}

/**
 * An address on this page to return to after signing in: a path such as
 * `/join?code=X`, never another origin (`//host`, `/\host`), whitespace or a
 * scheme. A hash route (`#/join?code=X`), which a tab that started signing in
 * on an older Fluidd remembers, becomes its path. Anything else is `/`.
 */
export function safeReturnTo (value: string): string {
  const path = value.startsWith('#/') ? value.slice(1) : value
  return /^\/[^\s\\]*$/.test(path) && !path.startsWith('//') ? path : '/'
}

/** Where this page is now, to come back to: its path, query and fragment. */
function currentAddress (): string {
  return `${window.location.pathname}${window.location.search}${window.location.hash}`
}

/**
 * Goes to `/authorize`. `silent` asks with `prompt=none`, and is tried at
 * most once per tab, so a console that says `login_required` is never asked
 * again in a loop.
 */
export async function startCentralSignIn (options: { silent: boolean, returnTo?: string }, go: (url: string) => void = (url) => window.location.assign(url)): Promise<void> {
  const url = await prepareAuthorize(options)
  // An older worker may answer /authorize with its cached printers page.
  if (!options.silent) await refreshServiceWorker()
  go(url)
}

/**
 * Remembers a new PKCE verifier and `state` for this tab, and answers the
 * `/authorize` URL that goes with them.
 */
export async function prepareAuthorize (options: { silent: boolean, returnTo?: string }): Promise<string> {
  signInRevision++
  const verifier = newVerifier()
  const state = newState()
  const pending: Pending = {
    state,
    verifier,
    returnTo: safeReturnTo(options.returnTo ?? currentAddress()),
    silent: options.silent
  }
  const store = session()
  store?.setItem(PENDING_KEY, JSON.stringify(pending))
  if (options.silent) store?.setItem(SILENT_KEY, '1')
  return authorizeUrl(authServerUrl(), {
    redirectUri: redirectUri(),
    challenge: await challengeFor(verifier),
    state,
    silent: options.silent
  })
}

/**
 * Whether an address is a return from `/authorize`: it carries the `state`
 * this page sent, with a `code` or an `error`. A page's own `code` (the
 * invite on /join?code=, the link code on /link?code=) comes without one.
 */
export function isAuthCallback (search: string): boolean {
  const query = new URLSearchParams(search)
  return query.has('state') && (query.has('code') || query.has('error'))
}

/** Whether to try a background `prompt=none` check on this load. */
export function shouldTrySilentSignIn (location: Pick<Location, 'origin' | 'protocol' | 'hostname' | 'search' | 'pathname'> = window.location): boolean {
  if (!centralLoginEnabled(location)) return false
  // Through accounts there is no hidden fetch: the cookie is on another origin. `checkAccountsSession` asks in a frame.
  if (accountsSignInEnabled(location)) return false
  // The silent check is a same-origin fetch of the console's `/authorize`; a
  // printer's address is another origin, so it signs in with a top-level trip.
  if (isPrinterSecureOrigin(location)) return false
  if (hasSession()) return false
  if (session()?.getItem(SILENT_KEY)) return false
  // A page's own code too (/join?code=): that page signs in for itself.
  const query = new URLSearchParams(location.search)
  if (query.has('code') || query.has('error')) return false
  // The console's own sign-in page is where `/authorize` sends a browser
  // with no session; asking `/authorize` from there would only come back
  // signed out and lose `continue`. Setup never talks to the console.
  return !/^\/(sign-in|setup)(?:\/|$)/.test(location.pathname)
}

/**
 * Uses the existing console contract without replacing this document. Only
 * the console's own origin can use its host-only, HttpOnly, Lax cookie here;
 * mode=same-origin also refuses a redirect crossing to any other origin.
 * PKCE/state stay in memory, separate from an explicit sign-in's callback.
 * A failed/unsupported check leaves the app usable and never navigates.
 */
export async function checkCentralSession (): Promise<void> {
  if (accountsSignInEnabled()) return checkAccountsSession()
  if (!shouldTrySilentSignIn() || session()?.getItem(PENDING_KEY)) return
  session()?.setItem(SILENT_KEY, '1')
  asked = 'asking'
  try {
    await silentSignIn(null)
  } finally {
    asked = 'settled'
  }
}

/**
 * KAN-13799: whether somebody is signed in is not always yes or no. The app runs while accounts is still being asked in
 * the background, and accounts may not answer at all: then it is not known, which is not the same as signed out.
 */
let asked: 'settled' | 'asking' | 'unanswered' = 'settled'

/**
 * Not known yet, or not to be found out: one of this person's own printers may be the one an address names, so nothing
 * is opened by its name alone. Whoever wants to wait waits for `accountKnown` (state.ts), which has a time limit.
 */
export function sessionUnknown (): boolean {
  return asked !== 'settled' && !hasSession()
}

/** Accounts was asked in the background and gave no answer. */
export function accountsUnanswered (): boolean {
  return asked === 'unanswered'
}

/** What a tab may ask accounts for in the background before it gives up and stays signed out. */
const FRAME_TIMEOUT_MS = 5000

/**
 * KAN-13770: whether the person is signed in at accounts (on another of our sites), asked beside the page instead of
 * with a trip of the whole page: Control loads once and the list stands while this is asked.
 *
 * The question is the one the trip asked, `/authorize?prompt=none` with a fresh state and PKCE verifier, and the rules
 * for asking are the same (`shouldAskAccounts`: once per tab, not after signing out, not on a return). It goes in
 * a hidden frame because accounts is another origin: a fetch may not read its answer, a frame may carry its cookie.
 * accounts and Control are one site, so the cookie (Lax) goes along in Safari and Firefox too, where another site's
 * would be held back.
 *
 * - The frame may not run scripts, open windows, post forms or move this page (`sandbox`): with `prompt=none` accounts
 *   only answers with a redirect, and the page it comes back to, Control's own root, is never started inside it.
 * - Only an answer at exactly our redirect address counts, with our state once and accounts' name as issuer. Its code is
 *   worth nothing without the verifier, which is kept in memory here and nowhere else.
 * - "Nobody is signed in", no answer in time, or an accounts that cannot be reached: the tab stays signed out, and
 *   signing in is the person's click. Control never leaves the page by itself, so it works while accounts does not.
 * - Only an answer settles it for this tab. Without one the next load asks again, and so does this one, once, when the
 *   page is seen again (`askAgainWhenSeen` in services/startup/session-start.ts).
 *
 * For whoever sets Control's headers: its own root must stay framable by itself (`X-Frame-Options: SAMEORIGIN` at most),
 * and a `frame-src` must name accounts and 'self'. Otherwise this check finds nobody and only the button signs in.
 */
async function checkAccountsSession (): Promise<void> {
  if (!shouldAskAccounts()) return
  session()?.setItem(SILENT_KEY, '1')
  asked = 'asking'
  let answered = false
  const revision = ++signInRevision
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), FRAME_TIMEOUT_MS)
  // A sign-in, a sign-out or another tab's session in the meantime stands, and this answer is dropped.
  const current = () => revision === signInRevision && !controller.signal.aborted && !hasSession() && !storedRefreshToken()
  try {
    const verifier = newVerifier()
    const state = newState()
    const callback = redirectUri()
    const url = authorizeUrl(authServerUrl(), { redirectUri: callback, challenge: await challengeFor(verifier), state, silent: true })
    const answer = await answerInFrame(url, callback, controller.signal)
    if (!answer || !current()) return
    // Settled is only "nobody is signed in there", to this very question, or a session: any other error says nothing about
    // the person, and a code nothing until it has been exchanged.
    answered = answer.searchParams.get('error') === 'login_required' && answer.searchParams.get('state') === state
    if (await redeemSilent(answer, { state, verifier, callback, base: cloudBaseUrl(), issuerOk: accountsIssuerOk, current, signal: controller.signal })) {
      // As after a return from accounts: the tab may ask again once this session has ended, but not within a minute.
      noteReturned()
      clearSilentAttempt()
    }
  } catch {
    // offline, timeout or refused at the exchange: signed out for now, and the app is usable
  } finally {
    window.clearTimeout(timeout)
    // The mark is this check's own only while nobody has signed in or out here since.
    const mine = revision === signInRevision
    if (!answered && mine) session()?.removeItem(SILENT_KEY)
    asked = !answered && mine ? 'unanswered' : 'settled'
  }
}

/**
 * Loads `url` in a hidden frame without scripts and answers the address it comes back to, once that is `callback`; null
 * when it ended anywhere else or was aborted. The frame is gone in every case.
 */
function answerInFrame (url: string, callback: string, signal: AbortSignal): Promise<URL | null> {
  return new Promise(resolve => {
    const frame = document.createElement('iframe')
    // Same origin only so that the address it comes back to can be read. Never `allow-scripts` beside it.
    frame.setAttribute('sandbox', 'allow-same-origin')
    frame.setAttribute('aria-hidden', 'true')
    frame.referrerPolicy = 'no-referrer'
    frame.tabIndex = -1
    // Out of reach of anything else on the page that goes through its frames.
    const host = document.createElement('div')
    host.style.display = 'none'
    host.attachShadow({ mode: 'closed' }).appendChild(frame)
    let done = false
    const end = (answer: URL | null) => {
      if (done) return
      done = true
      window.clearInterval(look)
      host.remove()
      resolve(answer)
    }
    const read = (): URL | null => {
      try {
        const at = new URL(frame.contentWindow!.location.href)
        return `${at.origin}${at.pathname}` === callback && !at.hash ? at : null
      } catch {
        return null // still at accounts, or nowhere yet
      }
    }
    // The address is there well before the page behind it has loaded, and only the address matters.
    const look = window.setInterval(() => {
      const at = read()
      if (at) end(at)
    }, 20)
    frame.addEventListener('load', () => end(read()))
    signal.addEventListener('abort', () => end(null))
    frame.src = url
    document.body.appendChild(host)
  })
}

/**
 * One `/authorize?prompt=none` fetch and, if it answers with a code, the
 * exchange. True when a new pair was stored. `failedRefresh` is for a session
 * whose refresh was refused: the dead pair is still stored then, and is
 * replaced, but only while it is still the stored one, so a sign-out or
 * another sign-in in the meantime is never overwritten.
 */
/**
 * The issuer check of the legacy path (a printer's own Control, app.muon3d.com, accounts sign-in off): either
 * console name, plus the accounts issuer when the console is a production one, because the console's issuer
 * moves to accounts (KAN-9808, KAN-9845). A staging or local console never vouches for accounts.
 */
function legacyIssuerOk (iss: string, consoleUrl: string): boolean {
  return sameConsole(iss, consoleUrl) || (iss === ACCOUNTS_ORIGIN && CONSOLE_ORIGINS.includes(consoleUrl.replace(/\/$/, '')))
}

/** The issuers a sign-in through accounts may name. accountsOrigin() only differs from ACCOUNTS_ORIGIN in the flag-on e2e harness. */
function accountsIssuerOk (iss: string, consoleUrl: string): boolean {
  return iss === ACCOUNTS_ORIGIN || iss === consoleUrl || iss === accountsOrigin()
}

interface SilentAsk {
  state: string;
  verifier: string;
  callback: string;
  /** The console this was asked for: an answer for another one is dropped. */
  base: string;
  issuerOk: (iss: string, consoleUrl: string) => boolean;
  current: () => boolean;
  signal: AbortSignal;
}

/**
 * The answer to a silent `/authorize`, read off the address it came back to: a code is exchanged for a session, and
 * anything that is not exactly what was asked for leaves the tab as it is. True when a session was stored.
 */
async function redeemSilent (url: URL, ask: SilentAsk): Promise<boolean> {
  const { state, verifier, callback, base, issuerOk, current, signal } = ask
  if (`${url.origin}${url.pathname}` !== callback || url.hash) return false
  const query = url.searchParams
  if (query.getAll('state').length !== 1 || query.get('state') !== state) return false
  if (query.getAll('iss').length !== 1 || !issuerOk(query.get('iss')!, base)) return false
  // login_required and every other OAuth error leave sign-in to the user.
  if (query.has('error') || query.getAll('code').length !== 1 || !query.get('code')) return false
  if (cookieMode()) {
    // The cookie session: the console sets the cookie, and no token comes back (KAN-9666).
    const made = await bffSession(query.get('code')!, verifier, callback, signal)
    if (!current() || cloudBaseUrl() !== base) return false
    adoptCookieSession(made.account)
    return true
  }
  const tokens = await cloudApi.exchangeCode(query.get('code')!, callback, verifier, signal)
  if (!current() || cloudBaseUrl() !== base) return false
  storeToken(tokens.access_token)
  storeRefreshToken(tokens.refresh_token)
  return true
}

async function silentSignIn (failedRefresh: string | null, renewCookie = false): Promise<boolean> {
  const revision = ++signInRevision
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), 5000)
  // A renewal of the cookie session (KAN-9666) is only for the session that was refused: another sign-in since leaves it be.
  const renewing = renewCookie ? sessionStamp() : null
  const current = () => revision === signInRevision && !controller.signal.aborted && (renewCookie
    ? sessionStamp() === renewing
    : failedRefresh === null ? !hasSession() : storedRefreshToken() === failedRefresh)
  try {
    const verifier = newVerifier()
    const state = newState()
    const base = cloudBaseUrl()
    const callback = redirectUri()
    const response = await fetch(authorizeUrl(base, {
      redirectUri: callback,
      challenge: await challengeFor(verifier),
      state,
      silent: true
    }), {
      credentials: 'same-origin',
      mode: 'same-origin',
      redirect: 'follow',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: controller.signal
    })
    // Only headers and the URL matter. Do not download/parse another app.
    await response.body?.cancel()
    if (!current() || cloudBaseUrl() !== base || !response.ok || !response.redirected) return false
    return await redeemSilent(new URL(response.url), { state, verifier, callback, base, issuerOk: legacyIssuerOk, current, signal: controller.signal })
  } catch {
    // offline, timeout, denied or unsupported: keep the app usable
    return false
  } finally {
    window.clearTimeout(timeout)
  }
}

/** Pages that sign a person in or out themselves: accounts is not asked from them. */
const NO_AUTO_TRIP = /^\/(?:sign-in|sign-out|signed-out|setup)(?:\/|$)/

/**
 * Through accounts: whether this load should ask `/authorize?prompt=none` now (in a hidden frame, `checkAccountsSession`). Only with no token of any kind
 * (a refresh token keeps a session alive on its own), no trip pending or already made by this tab, no sign-out
 * in the last quarter hour, and no current callback or successful return in the last minute.
 */
export function shouldAskAccounts (location: Pick<Location, 'origin' | 'protocol' | 'hostname' | 'search' | 'pathname'> = window.location): boolean {
  if (!accountsSignInEnabled(location) || !cloudSessionAllowed(location)) return false
  if (hasSession() || storedRefreshToken()) return false
  // Early capture scrubs the callback URL and clears the pending request before startup.
  if (early) return false
  const store = session()
  if (store?.getItem(SILENT_KEY) || store?.getItem(PENDING_KEY) || returnedRecently(store)) return false
  if (readSignedOut()) return false
  const query = new URLSearchParams(location.search)
  for (const name of ['code', 'error', 'state', 'iss']) if (query.has(name)) return false
  return !NO_AUTO_TRIP.test(location.pathname)
}

/** Least time between two recoveries in a tab, so a console that keeps refusing is not asked in a loop. */
const RECOVERY_GAP_MS = 60000
let lastRecovery = 0

/**
 * After the console refused a refresh: the browser session may still be
 * alive, and `/authorize?prompt=none` then issues a new pair without a
 * sign-in page (KAN-932). Once per minute per tab; only where the console
 * serves this page.
 */
export async function recoverCentralSession (failedRefresh: string, now: number = Date.now()): Promise<boolean> {
  if (accountsSignInEnabled()) return false // the refresh token is the keep-alive; with no token the next load asks accounts (checkAccountsSession)
  if (!centralLoginEnabled() || isPrinterSecureOrigin()) return false
  if (lastRecovery && now - lastRecovery < RECOVERY_GAP_MS) return false
  lastRecovery = now
  return silentSignIn(failedRefresh)
}

/** For tests. */
export function resetRecovery (): void {
  lastRecovery = 0
}

setSessionRecovery((failedRefresh) => recoverCentralSession(failedRefresh))

/**
 * After the console answered 401 to the cookie session (KAN-9666): the browser session may still be alive, and a
 * silent `/authorize?prompt=none` then gives a code for `POST /bff/session`. Not through accounts (its cookie is on
 * another origin: the next load asks there, `checkAccountsSession`), and not on a printer's address.
 */
export async function recoverCookieSession (): Promise<boolean> {
  if (!cookieMode() || accountsSignInEnabled() || !centralLoginEnabled() || isPrinterSecureOrigin()) return false
  return silentSignIn(null, true)
}

setCookieRecovery(() => recoverCookieSession())

/**
 * Reads a return from `/authorize` off the address, if this is one, and
 * puts the address back to where the trip started. Pure but for the tab's
 * own storage and the history entry it rewrites.
 */
export function takeCallback (location: Pick<Location, 'search'> = window.location, consoleUrl: string = cloudBaseUrl()): CallbackResult {
  const query = new URLSearchParams(location.search)
  const throughAccounts = accountsSignInEnabled()
  // Through accounts a return with an `iss` and no `state` is still a return: it is scrubbed and refused.
  const returned = isAuthCallback(location.search) || (throughAccounts && query.has('iss') && (query.has('code') || query.has('error')))
  if (!returned) return { outcome: 'none' }

  const store = session()
  let pending: Pending | null = null
  try {
    pending = JSON.parse(store?.getItem(PENDING_KEY) ?? 'null')
  } catch { /* unreadable: treated as none */ }
  store?.removeItem(PENDING_KEY)

  const returnTo = safeReturnTo(pending?.returnTo ?? '/')
  try {
    window.history.replaceState(window.history.state, '', `${window.location.origin}${returnTo}`)
  } catch { /* tests */ }

  if (!pending || query.get('state') !== pending.state) {
    return { outcome: 'error', message: 'That sign-in did not start here. Sign in again.', returnTo }
  }
  const iss = query.get('iss')
  const issuerOk = iss !== null && (throughAccounts ? accountsIssuerOk(iss, consoleUrl) : legacyIssuerOk(iss, consoleUrl))
  if (!issuerOk) {
    return { outcome: 'error', message: 'That sign-in came from the wrong place. Sign in again.', returnTo }
  }

  const error = query.get('error')
  if (error === 'access_denied' && isPrinterSecureOrigin()) return { outcome: 'error', message: ACCESS_DENIED_MESSAGE, returnTo }
  if (error === 'login_required' && pending.silent) return { outcome: 'signed_out', returnTo }
  if (error) return { outcome: 'error', message: query.get('error_description') || `Sign-in failed (${error}).`, returnTo }

  const code = query.get('code') ?? ''
  if (!code) return { outcome: 'error', message: 'Sign-in failed.', returnTo }
  noteReturned()
  return { outcome: 'code', code, verifier: pending.verifier, returnTo }
}

/** Accounts has just given this tab a code. */
function noteReturned (): void {
  try {
    session()?.setItem(RETURNED_KEY, String(Date.now()))
  } catch { /* no storage */ }
}

/** The return from accounts, taken off the address at start-up (before anything else runs), until the app uses it. */
let early: CallbackResult | null = null

/** Through accounts only: reads and scrubs a return from `/authorize` at once, keeping the outcome for `takeCallbackOnce`. */
export function captureCallbackEarly (): void {
  if (!accountsSignInEnabled()) return
  const result = takeCallback()
  early = result.outcome === 'none' ? null : result
}

/** The return from `/authorize` this load, whether it was taken at start-up or is still on the address. */
export function takeCallbackOnce (): CallbackResult {
  if (early) {
    const result = early
    early = null
    return result
  }
  return takeCallback()
}

/** What a printer's address says when the console refuses the account for that printer. */
export const ACCESS_DENIED_MESSAGE = `This account cannot use this printer. Sign in with the printer's owner account, or open ${PRODUCT_FULL}.`

/** Least time between a return from sign-in and the next automatic trip. */
export const RESIGNIN_GAP_MS = 60000

function returnedRecently (store: Storage | null, now = Date.now()): boolean {
  const returned = Number(store?.getItem(RETURNED_KEY) ?? 0)
  return !!returned && now - returned < RESIGNIN_GAP_MS
}

/**
 * A printer's address holds no refresh token, so when its 15-minute access
 * token runs out or is refused the page signs in again with a top-level trip.
 * Not if a trip came back within the last minute: that token was refused as
 * soon as it was issued, and another trip would only loop. The page then
 * shows the signed-out state. Not while a file is going up to the printer
 * either: leaving the page would cut the upload off, so the page stays,
 * signed out, and the account button signs in. True when a trip was started.
 */
export async function signInAgainOnPrinterOrigin (now: number = Date.now(), go?: (url: string) => void, busy: () => Promise<boolean> = uploadInProgress): Promise<boolean> {
  if (!isPrinterSecureOrigin() || !centralLoginEnabled()) return false
  if (returnedRecently(session(), now)) return false
  if (await busy()) return false
  await startCentralSignIn({ silent: false }, go)
  return true
}

let pageBusy: () => boolean = () => false

/**
 * Tells this module how to ask whether the page is in the middle of something
 * a top-level trip would cut off (a file uploading to the printer). The page
 * sets it at start; this module does not import the store (it would be a cycle).
 */
export function setPageBusyCheck (check: () => boolean) {
  pageBusy = check
}

async function uploadInProgress (): Promise<boolean> {
  try {
    return pageBusy()
  } catch {
    return false
  }
}

/**
 * The console's sign-in page follows `continue` only to the console's own
 * `/authorize`: a path beginning `/authorize?`, and nothing a browser could
 * read as another origin (`//host`, `/\host`) or another scheme.
 */
export function safeContinue (value: unknown): string | null {
  if (typeof value !== 'string') return null
  if (!value.startsWith('/authorize?')) return null
  // No whitespace, control characters or backslashes, which browsers fold
  // into a path in ways that can change its meaning.
  // eslint-disable-next-line no-control-regex
  if (/[\s\\\u0000-\u001f\u007f]/.test(value)) return null
  return value
}

/**
 * Where the sign-in page sends the browser once it holds a handoff: the
 * console's `/handoff`, carrying `continue` on as `next`. The console names
 * the handoff by its own URL; under its other name (KAN-414) the browser stays
 * on the name this page uses, where the session cookie and `/authorize` are.
 */
export function handoffUrl (handoff: string, next: string | null): string {
  const base = cloudBaseUrl()
  const given = new URL(handoff, base)
  if (!sameConsole(given.origin, base)) throw new Error('The sign-in handoff came from the wrong origin.')
  const url = new URL(`${given.pathname}${given.search}`, base)
  url.searchParams.set('next', next ?? '/')
  return url.toString()
}

/**
 * Signed out: no silent sign-in in this tab until the person signs in
 * again. Also all that signing out on a printer's own address does, where
 * the console's session is not this page's to end (KAN-2756).
 */
export function holdSilentSignIn (): void {
  signInRevision++
  session()?.setItem(SILENT_KEY, '1')
}

/**
 * Signs out of the console: a form post to `/logout`, which ends the browser
 * session and every session issued from it, and comes back here.
 */
export function signOutCentral (doc: Document = document): void {
  holdSilentSignIn()
  const form = doc.createElement('form')
  form.method = 'POST'
  // Through accounts, the browser session to end is accounts'; its `/logout` ends it and every session issued from it.
  form.action = `${authServerUrl()}/logout`
  form.style.display = 'none'
  const fields: Record<string, string> = { client_id: clientId(), post_logout_redirect_uri: redirectUri() }
  // Through accounts only. A random value kept nowhere: nothing reads it on the way back, so it cannot touch the
  // stored authorize state. Everywhere else the form is exactly what it always was.
  if (accountsSignInEnabled()) fields.state = newState()
  for (const [name, value] of Object.entries(fields)) {
    const input = doc.createElement('input')
    input.type = 'hidden'
    input.name = name
    input.value = value
    form.appendChild(input)
  }
  doc.body.appendChild(form)
  form.submit()
}

/** Forgets this tab's silent attempt, after an explicit sign-in succeeds. */
export function clearSilentAttempt (): void {
  signInRevision++
  session()?.removeItem(SILENT_KEY)
}

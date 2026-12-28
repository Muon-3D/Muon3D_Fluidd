/**
 * The account pages' own sign-in to the console (KAN-9877). The console never reads its browser session cookie on
 * `/v1` routes, so these pages hold a bearer token of their own: OAuth 2.1 authorization code + PKCE (S256) as the
 * public first-party client `accounts`, the same flow as Control's central login (`centralLogin.ts`).
 *
 * - No token: refresh it if there is a refresh token, else one silent `/authorize?prompt=none` (a same-origin
 *   fetch, as Control's), at most once per page load. `login_required` means the person must sign in.
 * - A 401 with a token: refresh once, then the silent path, then sign-in. A second 401 is the answer.
 * - Tokens sit in localStorage on this origin (https or loopback) and in memory elsewhere, under the same keys
 *   and with the same posture as Control's, which is a different origin.
 */
import { accountView, requireAccountView } from './shown-account'
import { buildAuthorizeUrl } from '@/services/oauth/url'
import { challengeFor, newState, newVerifier } from '@/services/oauth/pkce'
import { ApiOffline, ApiProblem, apiFetch, ACCOUNTS_CLIENT_ID, CALLBACK_PATH, REFRESH_KEY, TOKEN_KEY, TRIP_KEY, clearGeneration, clearTokensNow, dropCallbackReferrer, holdCallbackReferrer, mayTripToSignIn, memory, session } from './api'

export { ACCOUNTS_CLIENT_ID, CALLBACK_PATH, dropCallbackReferrer, holdCallbackReferrer, mayTripToSignIn }
/** What the account pages need: every `/v1/me*` route, and printers with their shares and invites. */
export const ACCOUNTS_SCOPE = 'account printers:read printers:write'

/** Never `muon.cloud.*`: those are Control's names, and this origin's tokens are not Control's. */
const PENDING_KEY = 'muon.accounts.authorize'

// Tokens this origin once kept under Control's names are not read and are deleted.
try {
  window.localStorage.removeItem('muon.cloud.token')
  window.localStorage.removeItem('muon.cloud.refresh')
} catch { /* no storage */ }

/**
 * The only `iss` a return may carry: the console sends one issuer for every client, control.muon3d.com today and
 * accounts.muon3d.com after the KAN-9808 switch. Exact values: never this page's own origin, localhost included.
 * (The console's discovery document is not proxied on the accounts host, so there is nothing to pin it to.)
 */
export const ACCEPTED_ISSUERS: readonly string[] = ['https://control.muon3d.com', 'https://accounts.muon3d.com']
let silentTried = false
let inflight: Promise<string | null> | null = null

function persists (): boolean {
  const { protocol, hostname } = window.location
  return protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(hostname)
}

function read (key: string): string | null {
  if (!persists()) return memory.get(key) ?? null
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

function write (key: string, value: string | null) {
  if (!persists()) {
    if (value === null) memory.delete(key)
    else memory.set(key, value)
    return
  }
  try {
    if (value === null) window.localStorage.removeItem(key)
    else window.localStorage.setItem(key, value)
  } catch {
    // Storage may be unavailable in restricted contexts.
  }
}

export function callbackUri (origin: string = window.location.origin): string {
  return `${origin}${CALLBACK_PATH}`
}

/** Drops the tokens and invalidates ongoing acquisition. */
export const clearAccountTokens = clearTokensNow

function storeTokens (access: string, refresh: string | null) {
  write(TOKEN_KEY, access)
  write(REFRESH_KEY, refresh)
}

/** An address on this site to return to: a path, never another origin, a backslash or whitespace. */
export function safeReturnPath (value: unknown): string {
  return typeof value === 'string' && /^\/[^\s\\]*$/.test(value) && !value.startsWith('//') ? value : '/account'
}

interface TokenAnswer { access_token: string, refresh_token?: string }

async function postToken (form: Record<string, string>, signal?: AbortSignal): Promise<TokenAnswer | null> {
  let response: Response
  try {
    response = await fetch('/token', {
      method: 'POST',
      // The callback page sets no-referrer; under it a same-origin POST would carry `Origin: null`.
      referrerPolicy: 'same-origin',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(form).toString(),
      signal
    })
  } catch (error) {
    throw error instanceof TypeError ? new ApiOffline(error.message) : error
  }
  // 5xx and 429 say nothing about the session: surface them, do not drop the tokens.
  if (response.status >= 500 || response.status === 429) throw new ApiOffline('The account service is busy.')
  let data: Partial<TokenAnswer> = {}
  try {
    data = await response.json()
  } catch {
    return null
  }
  return response.ok && typeof data.access_token === 'string' ? data as TokenAnswer : null
}

async function withRefreshLock<T> (run: () => Promise<T>): Promise<T> {
  const locks = (navigator as Navigator & { locks?: LockManager }).locks
  return locks ? locks.request('muon.accounts.refresh', run) : run()
}

/** One refresh. A refusal drops the pair (the session is over); another tab's rotation is used as it is. */
async function refresh (generation = clearGeneration()): Promise<string | null> {
  const token = read(REFRESH_KEY)
  if (!token) return null
  return withRefreshLock(async () => {
    if (generation !== clearGeneration()) return null
    const current = read(REFRESH_KEY)
    if (current !== token) return current ? read(TOKEN_KEY) : null
    const answer = await postToken({ grant_type: 'refresh_token', refresh_token: token, client_id: ACCOUNTS_CLIENT_ID })
    // A clear (sign-out, a new sign-in) while this was in flight wins: the old pair is not written back.
    if (generation !== clearGeneration() || read(REFRESH_KEY) !== token) return null
    if (!answer) {
      // A refusal drops the invalid pair but still allows this attempt to try the browser session.
      write(TOKEN_KEY, null)
      write(REFRESH_KEY, null)
      return null
    }
    storeTokens(answer.access_token, answer.refresh_token ?? null)
    return answer.access_token
  })
}

export function issuerOk (iss: string): boolean {
  return ACCEPTED_ISSUERS.includes(iss)
}

/** What a return from `/authorize` carries, checked against the state this page sent. */
function readReturn (url: URL, state: string): { code: string } | 'login_required' | null {
  const query = url.searchParams
  if (query.getAll('state').length !== 1 || query.get('state') !== state) return null
  if (query.getAll('iss').length !== 1 || !issuerOk(query.get('iss')!)) return null
  if (query.get('error') === 'login_required') return 'login_required'
  if (query.has('error') || query.getAll('code').length !== 1 || !query.get('code')) return null
  return { code: query.get('code')! }
}

/** One `/authorize?prompt=none` and, on a code, the exchange. Once per page load. */
async function silent (generation: string): Promise<string | null> {
  if (silentTried || generation !== clearGeneration()) return null
  silentTried = true
  return browserToken(generation)
}

/** A provider link starts under the browser session, even with an existing client token. */
export async function checkProviderAccount () {
  const view = requireAccountView()
  const generation = clearGeneration()
  const bearer = await browserToken(generation)
  if (!bearer) throw loginRequired()
  await view.check(bearer, 'write')
  view.assertOpen()
  checkAccessToken(bearer)
  if (generation !== clearGeneration()) throw loginRequired()
}

async function browserToken (generation: string): Promise<string | null> {
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), 5000)
  try {
    const verifier = newVerifier()
    const state = newState()
    const callback = callbackUri()
    const challenge = await challengeFor(verifier)
    if (generation !== clearGeneration()) return null
    const response = await fetch(buildAuthorizeUrl(window.location.origin, {
      clientId: ACCOUNTS_CLIENT_ID,
      redirectUri: callback,
      challenge,
      state,
      silent: true,
      scope: ACCOUNTS_SCOPE
    }), {
      credentials: 'same-origin',
      mode: 'same-origin',
      redirect: 'follow',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: controller.signal
    })
    await response.body?.cancel()
    if (!response.ok || !response.redirected) return null
    const url = new URL(response.url)
    if (`${url.origin}${url.pathname}` !== callback || url.hash) return null
    const result = readReturn(url, state)
    if (!result || result === 'login_required' || generation !== clearGeneration()) return null
    const answer = await postToken({
      grant_type: 'authorization_code', code: result.code, redirect_uri: callback, client_id: ACCOUNTS_CLIENT_ID, code_verifier: verifier
    }, controller.signal)
    if (!answer) return null
    // A clear (here or in another tab) while this ran wins: another person's answer is not stored.
    return await withRefreshLock(async () => {
      if (generation !== clearGeneration()) return null
      storeTokens(answer.access_token, answer.refresh_token ?? null)
      return answer.access_token
    })
  } catch {
    return null
  } finally {
    window.clearTimeout(timeout)
  }
}

/** A fresh access token: refresh, else the silent path. Concurrent callers share one attempt. */
function obtain (): Promise<string | null> {
  inflight ??= (async () => {
    const generation = clearGeneration()
    const token = await refresh(generation)
    if (generation !== clearGeneration()) return null
    return token ?? await silent(generation)
  })().finally(() => { inflight = null })
  return inflight
}

// Only a local check before dispatch can report this rotation.
const tokenRotated = loginRequired()

export function checkAccessToken (bearer: string) {
  if (bearer !== read(TOKEN_KEY)) throw tokenRotated
}

function loginRequired (): ApiProblem {
  return new ApiProblem({
    status: 401, code: 'login_required', title: 'Sign in required', detail: 'Sign in to continue.', request_id: null, ext: {}, retryAfterS: null
  })
}

/**
 * Runs `call` with a bearer for the account pages. No token: refresh or silently sign in first. A 401: renew once
 * and run it again; a second 401 is the answer. With nothing to renew from, a 401 `login_required` problem, which
 * the pages turn into the sign-in page.
 */
export async function withAccountToken<T> (call: (bearer: string) => Promise<T>): Promise<T> {
  const token = read(TOKEN_KEY) ?? await obtain()
  if (!token) throw loginRequired()
  try {
    return await call(token)
  } catch (error) {
    if (!(error instanceof ApiProblem) || error.status !== 401) throw error
    // Another call may have renewed it already.
    const stored = read(TOKEN_KEY)
    let next = stored && stored !== token ? stored : null
    if (!next) {
      if (stored === token) write(TOKEN_KEY, null)
      next = await obtain()
    }
    if (!next) throw error
    try {
      return await call(next)
    } catch (err) {
      const latest = read(TOKEN_KEY)
      if (err !== tokenRotated || !latest || latest === next) throw err
      return call(latest)
    }
  }
}

/** The sign-out call must never hold the sign-out up. */
const SIGN_OUT_WAIT_MS = 4000

/**
 * Step 1 of sign-out: ends this client's own console session with its access token (`POST /v1/auth/sign-out`). An
 * expired token is renewed once; a failure of any kind is swallowed, because the browser-session logout and the
 * local clear that follow must still run for the same account. A changed view loads its own account instead.
 */
export async function endClientSession (): Promise<boolean> {
  const view = accountView()
  view?.noteSignOutRequest()
  try {
    const call = async (bearer: string) => {
      if (view) {
        await view.check(bearer, 'write')
        checkAccessToken(bearer)
      }
      return apiFetch('/v1/auth/sign-out', { method: 'POST', bearer, headers: view?.headers(bearer) })
    }
    const run = async () => {
      // Only a refresh token left: renew first, as for an expired one.
      let token = read(TOKEN_KEY) ?? await refresh()
      if (!token) return
      try {
        await call(token)
      } catch (error) {
        if (!(error instanceof ApiProblem) || error.status !== 401) return
        token = await refresh()
        if (token) await call(token)
      }
    }
    await Promise.race([run(), new Promise<void>(resolve => setTimeout(resolve, SIGN_OUT_WAIT_MS))])
  } catch { /* never blocks the sign-out */ }
  if (view && !view.open) return false
  clearAccountTokens()
  return true
}

/** For tests. */
export function resetOAuthForTests () {
  silentTried = false
  inflight = null
  memory.clear()
  session()?.removeItem(TRIP_KEY)
  session()?.removeItem(PENDING_KEY)
}

/**
 * The top-level return at `/auth/callback`: the state this tab sent, the issuer, the code exchanged with the
 * verifier, tokens stored. Resolves the path to go on to (same-origin path only), or null when the return is not
 * one this tab started.
 */
export async function completeCallback (search: string = ''): Promise<string | null> {
  const store = session()
  let pending: { state: string, verifier: string, returnTo: string } | null = null
  try {
    pending = JSON.parse(store?.getItem(PENDING_KEY) ?? 'null')
  } catch { /* unreadable: none */ }
  store?.removeItem(PENDING_KEY)
  if (!pending) return null
  const result = readReturn(new URL(`${window.location.origin}${CALLBACK_PATH}${search}`), pending.state)
  if (!result || result === 'login_required') return null
  const answer = await postToken({
    grant_type: 'authorization_code', code: result.code, redirect_uri: callbackUri(), client_id: ACCOUNTS_CLIENT_ID, code_verifier: pending.verifier
  })
  if (!answer) return null
  storeTokens(answer.access_token, answer.refresh_token ?? null)
  return safeReturnPath(pending.returnTo)
}

/** The `/authorize` URL of a top-level trip that comes back to `/auth/callback`, remembering what it needs. */
export async function beginAuthorize (returnTo: string, silentTrip: boolean): Promise<string> {
  const verifier = newVerifier()
  const state = newState()
  session()?.setItem(PENDING_KEY, JSON.stringify({ state, verifier, returnTo: safeReturnPath(returnTo) }))
  return buildAuthorizeUrl(window.location.origin, {
    clientId: ACCOUNTS_CLIENT_ID,
    redirectUri: callbackUri(),
    challenge: await challengeFor(verifier),
    state,
    silent: silentTrip,
    scope: ACCOUNTS_SCOPE
  })
}

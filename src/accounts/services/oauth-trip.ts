export const CALLBACK_PATH = '/auth/callback'

/** The callback page is up: no referrer for anything it sends, until it is done. */
export function holdCallbackReferrer () {
  if (!document.getElementById('cbref')) document.head.insertAdjacentHTML('beforeend', '<meta name=referrer content=no-referrer id=cbref>')
}

/** The callback page is done: referrers go back to normal for the rest of the site. */
export function dropCallbackReferrer () {
  document.getElementById('cbref')?.remove()
}

/** What the lazy OAuth code and its callers share; kept out of `oauth-lite.ts`, which loads with the first paint. */
export const ACCOUNTS_CLIENT_ID = 'accounts'
export const TRIP_KEY = 'muon.accounts.signin-trip'

export function session (): Storage | null {
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

/**
 * Whether to go to the sign-in page now. Not twice within a minute in one tab: a console that signs a person in and
 * still refuses their token is an error to show, not a loop to run.
 */
export function mayTripToSignIn (now: number = Date.now()): boolean {
  const store = session()
  const last = Number(store?.getItem(TRIP_KEY) ?? 0)
  if (last && now - last < 60000) return false
  store?.setItem(TRIP_KEY, String(now))
  return true
}

/** Where the tokens are kept on an origin that does not persist them (plain http off loopback): this page load only. */
export const memory = new Map<string, string>()
export const TOKEN_KEY = 'muon.accounts.token'
export const REFRESH_KEY = 'muon.accounts.refresh'
let generation = 0
/** Changes with every clear, so a refresh that began before one knows it must not store its answer. */
export const clearGeneration = () => generation

/**
 * Drops both account tokens now, synchronously, with no dynamic import: a sign-in start must not depend on the lazy OAuth
 * chunk loading (a tab left open across a deploy has a stale chunk name). Used by the sign-in and sign-up pages and by
 * `startProvider`, so a second person never inherits the first person's token.
 */
export function clearTokensNow () {
  generation++
  memory.delete(TOKEN_KEY)
  memory.delete(REFRESH_KEY)
  try {
    window.localStorage.removeItem(TOKEN_KEY)
    window.localStorage.removeItem(REFRESH_KEY)
  } catch { /* no storage */ }
}

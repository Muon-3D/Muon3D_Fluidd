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

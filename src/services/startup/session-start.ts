/**
 * Whether somebody is signed in, asked by the small first script (start.ts) while the app itself is still being fetched
 * (KAN-13770). The app takes the same answers: each question goes out once per load, whoever asks first.
 */
import { hasSession, startCloudSession } from '@/services/muon-cloud/api'
import { accountsUnanswered, checkCentralSession } from '@/services/muon-cloud/centralLogin'

export interface SessionStart {
  /** This origin's own session is known: the app starts after it, so whoever is signed in is so from the first frame. */
  known: Promise<void>;
  /** With no session here, accounts has been asked too. The app does not wait for it: the list stands meanwhile. */
  checked: Promise<void>;
}

/** Pages that never ask anything of the cloud: first-run setup and the console's own sign-in page (05 §7). */
const ASKS_NOTHING = /^\/(?:setup|sign-in)(?:\/|$)/

let started: SessionStart | null = null

export function startSession (pathname: string = window.location.pathname): SessionStart {
  if (ASKS_NOTHING.test(pathname)) return { known: Promise.resolve(), checked: Promise.resolve() }
  if (!started) {
    // Neither ever rejects: no answer is "signed out for now".
    const known = startCloudSession().catch(() => {})
    started = { known, checked: known.then(() => checkCentralSession()).catch(() => {}) }
  }
  return started
}

/**
 * When accounts gave no answer (a slow line, or none), a person who is signed in there would look signed out in this tab.
 * So it is asked once more by itself when the page is seen again; `adopt` takes the session that was found, as it takes
 * one from another tab. Never a second time: after that a reload asks, or the person signs in.
 */
export function askAgainWhenSeen (adopt: () => Promise<unknown>): void {
  if (!accountsUnanswered()) return
  const again = () => {
    if (document.visibilityState !== 'visible') return
    document.removeEventListener('visibilitychange', again)
    window.removeEventListener('focus', again)
    checkCentralSession().then(() => hasSession() ? adopt() : undefined).catch(() => {})
  }
  document.addEventListener('visibilitychange', again)
  window.addEventListener('focus', again)
}

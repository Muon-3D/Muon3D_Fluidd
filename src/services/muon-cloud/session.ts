/**
 * The cookie session's owner (KAN-9666), for Control served by the console on a hosted origin.
 *
 * Where the console has the BFF turned on (`GET /bff/capabilities`), Control's session is an HttpOnly cookie the
 * console sets (`POST /bff/session`) and the browser sends on its own. No token exists for script to read: this
 * module holds only whether this tab is signed in, which account, and a `generation` that counts every sign-in,
 * re-authentication and sign-out of this tab. Nothing here is a credential, and nothing here is written to storage.
 *
 * `sessionStamp()` (api.ts) turns the state into what identity guards compare: the token itself in the legacy mode,
 * `gen:<n>` here. A guard that captured a stamp and finds another later knows the session changed under it.
 *
 * The one cross-tab channel carries only `{ type }` (never an account, id or credential): other tabs ask the console.
 *
 * This file imports nothing, so api.ts can depend on it.
 */
/** What this module keeps of the account: its id. (It imports nothing from api.ts: that would be a cycle.) */
export interface SessionAccount { id: string }

/** What a stamp of the cookie session starts with. A bearer token never does (they are base64url words). */
export const STAMP_PREFIX = 'gen:'

/** The BroadcastChannel every tab of this origin shares for session changes. */
export const SESSION_CHANNEL = 'muon.cloud.session'

export type SessionMessage = { type: 'signed-out' | 'session-changed' }

interface CookieState {
  /** Whether the console speaks the cookie session on this page (decided once per page load). */
  enabled: boolean;
  signedIn: boolean;
  account: SessionAccount | null;
  generation: number;
}

const state: CookieState = { enabled: false, signedIn: false, account: null, generation: 0 }

/** Whether this page's session is the console's cookie. False until the capabilities answered yes. */
export function cookieMode (): boolean {
  return state.enabled
}

/** Decided by api.ts's capabilities check (and by tests). Turning it off forgets the session state. */
export function setCookieMode (enabled: boolean): void {
  state.enabled = enabled
  if (!enabled) {
    state.signedIn = false
    state.account = null
  }
}

/** How many times this tab's session has been made or ended. Only ever goes up. */
export function sessionGeneration (): number {
  return state.generation
}

export function cookieSignedIn (): boolean {
  return state.enabled && state.signedIn
}

export function cookieAccount (): SessionAccount | null {
  return state.enabled && state.signedIn ? state.account : null
}

/** A session was made or renewed (a sign-in, a re-authentication): a new generation. */
export function markCookieSignedIn (account: SessionAccount | null): void {
  state.signedIn = true
  state.account = account
  state.generation++
}

/** The session ended here (sign-out, or the console refused the cookie): a new generation, no session. */
export function markCookieSignedOut (): void {
  if (!state.signedIn && state.account === null) return
  state.signedIn = false
  state.account = null
  state.generation++
}

export function isStamp (value: string | null | undefined): boolean {
  return typeof value === 'string' && value.startsWith(STAMP_PREFIX)
}

let channel: BroadcastChannel | null = null
let listening: ((message: SessionMessage) => void) | null = null

function open (): BroadcastChannel | null {
  if (channel) return channel
  if (typeof BroadcastChannel === 'undefined') return null
  try {
    channel = new BroadcastChannel(SESSION_CHANNEL)
    channel.onmessage = (event: MessageEvent) => {
      const type = (event.data as { type?: unknown } | null)?.type
      if (type === 'signed-out' || type === 'session-changed') listening?.({ type })
    }
  } catch {
    channel = null
  }
  return channel
}

/** Tells the other tabs. The message names a kind of change and nothing else. */
export function announceToOtherTabs (type: SessionMessage['type']): void {
  if (!state.enabled) return
  try {
    const message: SessionMessage = { type }
    open()?.postMessage(message)
  } catch { /* the other tabs find out on their next call or when they regain focus */ }
}

/** What this tab does when another tab says the session changed. One listener. */
export function onOtherTabs (listener: ((message: SessionMessage) => void) | null): void {
  listening = listener
  if (listener) open()
}

/** For tests: forget everything and close the channel. */
export function resetCookieSession (): void {
  state.enabled = false
  state.signedIn = false
  state.account = null
  state.generation = 0
  listening = null
  channel?.close()
  channel = null
}

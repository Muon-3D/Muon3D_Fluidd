/**
 * Return to intent (storyboard 2.7, KAN-9366): someone who chooses Share while
 * signed out is asked to sign in first; once they are back, the share sheet
 * reopens on the same printer. The intent is kept in this browser for a few
 * minutes, survives the sign-in page and a reload, and is used once.
 */
const KEY = 'muon.share-intent'
export const INTENT_TTL_MS = 15 * 60 * 1000

export interface ShareIntent {
  kind: 'share';
  /** The printer card's key, so the sheet can reopen on the same card. */
  printerKey: string;
  name: string;
  at: number;
}

const store = (): Storage | null => {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

export function saveShareIntent (printerKey: string, name: string, now: number = Date.now()): void {
  try {
    store()?.setItem(KEY, JSON.stringify({ kind: 'share', printerKey, name, at: now } satisfies ShareIntent))
  } catch { /* storage full or blocked: the person just chooses Share again */ }
}

function read (now: number): ShareIntent | null {
  const raw = store()?.getItem(KEY)
  if (!raw) return null
  try {
    const v = JSON.parse(raw) as Partial<ShareIntent>
    if (v.kind === 'share' && typeof v.printerKey === 'string' && typeof v.name === 'string' && typeof v.at === 'number' && now - v.at <= INTENT_TTL_MS && v.at <= now + 60000) {
      return v as ShareIntent
    }
  } catch { /* unreadable */ }
  store()?.removeItem(KEY)
  return null
}

/** What is waiting, without using it up. */
export const peekShareIntent = (now: number = Date.now()): ShareIntent | null => read(now)

/** What is waiting, once: it is forgotten as it is returned. */
export function takeShareIntent (now: number = Date.now()): ShareIntent | null {
  const intent = read(now)
  if (intent) store()?.removeItem(KEY)
  return intent
}

/** "Not now", or the printer is gone. */
export function clearShareIntent (): void {
  try { store()?.removeItem(KEY) } catch { /* nothing to clear */ }
}

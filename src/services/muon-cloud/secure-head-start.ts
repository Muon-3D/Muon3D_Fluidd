/**
 * How long a printer's secure name has the field to itself (KAN-9748).
 *
 * Behind a router with DNS rebinding protection `<label>.muonlan.net` never resolves. The browser can take as long as the
 * probe allows (8 s) to say so, and every other way in waited behind it. So the name gets a short head start; after it the
 * next permitted route starts beside it. The probe is never cut off: it finishes by itself, and the name is used again as
 * soon as it answers in time.
 *
 * This browser remembers which names it had to move past, on which network, so a reload does not pay the head start
 * again. A browser cannot name its network, so the printer's addresses there stand for it. The memory only shortens the
 * head start: it never stops the name being asked, and one answer from the name clears it.
 */

/** A name never moved past on this network. */
export const HEAD_START_MS = 700
/** A name moved past here before: still long enough for one that works again to win. */
export const REMEMBERED_HEAD_START_MS = 250
/** A memory older than this is not believed. */
export const REMEMBERED_FOR_MS = 24 * 60 * 60_000

const KEY = 'muon.secureName.slow'

interface Slow { network: string, at: number }

function read (): Record<string, Slow> {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch { return {} }
}

function write (all: Record<string, Slow>) {
  try {
    localStorage.setItem(KEY, JSON.stringify(all))
  } catch { /* no storage: every load gives the full head start */ }
}

export const networkOf = (addrs: ReadonlyArray<string> | null | undefined): string => [...(addrs ?? [])].sort().join(' ')

export function headStartFor (name: string, network: string, now = Date.now()): number {
  const slow = read()[name]
  return slow && slow.network === network && now - slow.at < REMEMBERED_FOR_MS ? REMEMBERED_HEAD_START_MS : HEAD_START_MS
}

export function noteSlowName (name: string, network: string, now = Date.now()) {
  write({ ...read(), [name]: { network, at: now } })
}

export function forgetSlowName (name: string) {
  const all = read()
  if (!(name in all)) return
  delete all[name]
  write(all)
}

/** `promise`'s value, or null when it has not settled after `ms`. */
export function within<T> (promise: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(null), ms)
    promise.then(value => { clearTimeout(timer); resolve(value) }, error => { clearTimeout(timer); reject(error) })
  })
}

/** The printers whose secure name is still being asked in the background, by id: only the newest asking counts. */
export const asking = new Map<string, symbol>()

/** Ends the background asking for a printer, or for all of them: it was removed, or the person signed out. */
export function stopAsking (id?: string | null) {
  if (id) asking.delete(id.toLowerCase())
  else if (id === undefined) asking.clear()
}

/** What a secure name did: `unreachable` failed at once, `late` ran out of time or failed after a while, `answered` HTTP but not a yes. */
export type SecureReach = 'reached' | 'blocked' | 'unreachable' | 'late' | 'answered'

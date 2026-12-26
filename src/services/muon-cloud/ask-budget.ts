/**
 * Opening a printer and pressing always find a free connection (KAN-14142).
 *
 * What was measured on 26 December 2026 (Chromium 158 and Chrome 159 on macOS, against addresses that never answer):
 * - a request to such an address holds one connection, and a second one after 0.3 s;
 * - aborting the request gives neither back. They stay until the computer itself gives up on the address, 75 s on a Mac,
 *   also when the page is reloaded or closed;
 * - they count against one total for the whole browser, every tab and every site: 256 at least, 320 to 480 seen. Once it is
 *   used up, a new request to anywhere waits, and so does one over a connection that was open and idle.
 *
 * So nothing can be freed at the moment something else needs a connection: the room has to be there before. Every ask that
 * looks for printers is booked here, and one that got no answer stays booked for as long as any system may keep it. The
 * book is shared by the tabs of one origin and outlives a reload. Tabs of other origins cannot see it, so the limit is low
 * enough for three of them: 3 x 64 = 192 of 256, which leaves 64 for opening, the stop, sign-in and the account's list.
 */

/** The most connections the asks of one origin may hold, those left over from before a reload included. */
export const MOST_HELD = 64
/** The most of them for going through whole networks: the rest is for the printers already known. */
export const MOST_FOR_RANGES = 48
/** What an address that does not answer holds. */
export const PER_ASK = 2
/**
 * How long it may be held: the longest known of the systems, not the one this runs on. macOS 75 s (measured on macOS 27,
 * 26 December 2026). Linux 131 s (tcp_syn_retries, https://docs.kernel.org/networking/ip-sysctl.html); Android has that
 * kernel. Neither Android nor Windows was measured, and for Windows 10 and 11 no documented default was found.
 */
export const KEPT_MS = 135_000
/** Unanswered asks at one address: the browser opens 6 connections to one address at most, and 2 stay free there. */
export const MOST_PER_ADDRESS = 2

const PREFIX = 'muon-asks:'
const LOOK_AGAIN_MS = 100

type Row = [host: string, until: number]

const me = `${PREFIX}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
const mine = new Set<Row>()

const write = (key: string, rows: Row[]) => {
  if (rows.length) localStorage.setItem(key, JSON.stringify(rows))
  else localStorage.removeItem(key)
}

const isRow = (row: unknown): row is Row => Array.isArray(row) && typeof row[0] === 'string' && Number.isFinite(row[1])

/** Every ask still counted, of all tabs of this origin. Null when the book cannot be read: then there is no room. */
function booked (): Row[] | null {
  try {
    const now = Date.now()
    for (const row of mine) if (row[1] <= now) mine.delete(row)
    const all = [...mine]
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(PREFIX) || key === me) continue
      let rows: unknown
      try { rows = JSON.parse(localStorage.getItem(key) ?? '[]') } catch { rows = null }
      if (!Array.isArray(rows) || !rows.every(isRow)) {
        // Not readable: it counts as full, and is over after the longest time like any other.
        rows = Array.from({ length: MOST_HELD / PER_ASK }, (): Row => ['', now + KEPT_MS])
        write(key, rows as Row[])
      }
      // A clock that was set back must not keep a row for longer than that either.
      const left = (rows as Row[]).filter(row => row[1] > now).map(([host, until]): Row => [host, Math.min(until, now + KEPT_MS)])
      if (left.length !== (rows as Row[]).length || left.some((row, i) => row[1] !== (rows as Row[])[i][1])) write(key, left)
      all.push(...left)
    }
    return all
  } catch {
    return null
  }
}

/** The connections the asks may hold now. */
export function heldConnections (): number {
  const rows = booked()
  return rows ? rows.length * PER_ASK : Infinity
}

/** Books an ask at `host` before it is sent. Call what it returns once the address, or the system, has answered. */
export function bookAsk (host: string): () => void {
  const row: Row = [host, Date.now() + KEPT_MS]
  mine.add(row)
  const save = () => { try { write(me, [...mine]) } catch { /* booked() says there is no room then */ } }
  save()
  return () => { if (mine.delete(row)) save() }
}

/** Whether `host` may be asked now, within `most` connections in all. */
export function mayAsk (host: string, most = MOST_HELD): boolean {
  const rows = booked()
  return !!rows && (rows.length + 1) * PER_ASK <= most && rows.filter(row => row[0] === host).length < MOST_PER_ADDRESS
}

/** Waits until `host` may be asked. False when the search was ended or `patience` ran out first. */
export async function untilMayAsk (host: string, { most = MOST_HELD, signal, patience = Infinity }: { most?: number, signal?: AbortSignal, patience?: number } = {}): Promise<boolean> {
  const end = Date.now() + patience
  while (!signal?.aborted) {
    if (mayAsk(host, most)) return true
    if (Date.now() >= end) return false
    await new Promise<void>(resolve => {
      const done = () => { clearTimeout(timer); signal?.removeEventListener('abort', done); resolve() }
      const timer = setTimeout(done, LOOK_AGAIN_MS)
      // An ended search is over at once, not at its next look.
      signal?.addEventListener('abort', done, { once: true })
    })
  }
  return false
}

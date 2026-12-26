import { stopRunning } from '@/services/control/stop-running'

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
 * enough for three of them: 3 x 48 = 144 of 256, which leaves 112 for opening, the stop, sign-in and the account's list.
 * Going through whole networks takes long that way. Nobody has to wait for it: a printer's page asks that printer who else
 * is there, and whole networks are gone through where it keeps no list or a person presses for it (KAN-14152).
 */

/** The most connections the asks of one origin may hold, those left over from before a reload included. */
export const MOST_HELD = 48
/** The most of them for going through whole networks: the rest is for the printers already known. */
export const MOST_FOR_RANGES = 32
/** What an address that does not answer holds. A name can stand for several addresses, tried one after the other. */
const PER_ADDRESS = 2
const PER_NAME = 4
/**
 * How long it may be held: the longest known of the systems, not the one this runs on. macOS 75 s (measured on macOS 27,
 * 26 December 2026). Linux 131 s (tcp_syn_retries, https://docs.kernel.org/networking/ip-sysctl.html); Android has that
 * kernel. Windows is shorter, about 21 s. A name: 240 s, after which the browser itself gives up.
 */
export const KEPT_MS = 135_000
const KEPT_NAME_MS = 240_000
/** Unanswered asks at one address: the browser opens 6 connections to one address at most, and 2 stay free there. */
export const MOST_PER_ADDRESS = 2

/**
 * After this another tab's booking of the same moment is seen. Two tabs of one origin run in processes of their own, and
 * what one writes to localStorage reaches the other 5 ms later, never at once (300 of 300 rounds, Chromium 158, 26
 * December 2026). navigator.locks is not there on a printer's own http page.
 */
const SEEN_BY_TABS_MS = 100

const PREFIX = 'muon-asks:'
/** What a page that has gone left behind. Nobody adds to it, so it needs no second look. */
const LEFT = `${PREFIX}left:`
const LOOK_AGAIN_MS = 100
/** How far bookings of one moment may run ahead of the clock, each a millisecond after the other. */
const AHEAD_MS = 1000

type Row = [host: string, until: number]

const isAddress = (host: string) => /^\d{1,3}(\.\d{1,3}){3}(:\d+)?$/.test(host)
const holds = (host: string) => isAddress(host) ? PER_ADDRESS : PER_NAME
const keptFor = (host: string) => isAddress(host) ? KEPT_MS : KEPT_NAME_MS
/** Asked no more often than this, a silent address always has a place for the next ask. */
export const evenly = (host: string) => keptFor(host) / MOST_PER_ADDRESS
const sum = (rows: Booked[]) => rows.reduce((all, b) => all + holds(b.row[0]), 0)

const me = `${PREFIX}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
const mine = new Set<Row>()
let last = 0

/** Also with nothing in it: the other tabs see that this one is there. */
const save = () => localStorage.setItem(me, JSON.stringify([...mine]))
const isThere = () => { try { save() } catch { /* booked() says there is no room then */ } }
isThere()
window.addEventListener('pageshow', isThere)
window.addEventListener('pagehide', () => {
  try {
    if (mine.size) localStorage.setItem(me.replace(PREFIX, LEFT), JSON.stringify([...mine]))
    localStorage.removeItem(me)
  } catch { /* booked() says there is no room then */ }
})

const isRow = (row: unknown): row is Row => Array.isArray(row) && typeof row[0] === 'string' && Number.isFinite(row[1])

/** A booking and the tab it is of. */
interface Booked { row: Row, of: string }

/**
 * Further ahead than any booking can be: from before the clock was set back. How long it is still held is not known any
 * more, so it counts from now on for the full time, and is written down so. (A clock that jumps ahead ends bookings too
 * early. That cannot be seen from here, and it takes a jump of minutes in the middle of a search.)
 */
const ahead = (row: Row, now: number) => row[1] > now + keptFor(row[0]) + AHEAD_MS
const fromNow = (rows: Row[], now: number) => {
  // Each a millisecond after the other, so that which is the older one stays clear.
  rows.forEach((row, i) => { if (ahead(row, now)) row[1] = now + keptFor(row[0]) + i })
}
/**
 * Such rows in the list of another tab: that tab puts them right itself at its next look. One that has crashed never does,
 * so after the full time without a change, by this page's own steady clock, they are taken out.
 */
const aheadSince = new Map<string, { at: number, text: string | null }>()

const isOver = (row: Row, now: number) => row[1] <= now

/** Every ask still counted, of all tabs of this origin. Null when the book cannot be read: then there is no room. */
function booked (): Booked[] | null {
  try {
    const now = Date.now()
    if ([...mine].some(row => ahead(row, now))) {
      fromNow([...mine], now)
      save()
    }
    for (const row of mine) if (isOver(row, now)) mine.delete(row)
    const all = [...mine].map((row): Booked => ({ row, of: me }))
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(PREFIX) || key === me) continue
      let rows: unknown
      try { rows = JSON.parse(localStorage.getItem(key) ?? '[]') } catch { rows = null }
      if (!Array.isArray(rows) || !rows.every(isRow)) {
        // Not readable: it counts as full, and is over after the longest time like any other.
        rows = Array.from({ length: MOST_HELD / PER_ADDRESS }, (): Row => ['0.0.0.0', now + KEPT_MS])
        localStorage.setItem(key, JSON.stringify(rows))
      }
      if (!(rows as Row[]).some(row => ahead(row, now))) aheadSince.delete(key)
      else if (key.startsWith(LEFT)) {
        // Nobody else will: written once, so that it ends.
        fromNow(rows as Row[], now)
        localStorage.setItem(key, JSON.stringify(rows))
      } else {
        const text = localStorage.getItem(key)
        const seen = aheadSince.get(key)
        // A list that still changes is that of a tab that is there.
        if (seen?.text !== text) aheadSince.set(key, { at: performance.now(), text })
        else if (performance.now() - seen!.at > KEPT_NAME_MS) {
          rows = (rows as Row[]).filter(row => !ahead(row, now))
          localStorage.setItem(key, JSON.stringify(rows))
        }
      }
      const left = (rows as Row[]).filter(row => !isOver(row, now))
      // Only what a gone page left is tidied up here: a tab that is there may be booking in this very moment.
      if (!left.length && key.startsWith(LEFT)) localStorage.removeItem(key)
      all.push(...left.map((row): Booked => ({ row, of: key })))
    }
    return all
  } catch {
    return null
  }
}

/** Where an ask is out, or stayed without an answer and still counts. */
export function hangingHosts (): Set<string> {
  return new Set(booked()?.map(b => b.row[0]))
}

/** The connections the asks may hold now. */
export function heldConnections (): number {
  const rows = booked()
  return rows ? sum(rows) : Infinity
}

declare const taken: unique symbol

/**
 * The permission to ask one address once. It is the booking: from the moment it is handed out it counts, so asks that
 * start side by side cannot all pass on the same free place. Only this file makes one, and nothing in discovery.ts sends
 * an ask of the search without it.
 */
export interface Ask {
  readonly host: string
  /** The address, or the system, has answered, or it was not asked after all: nothing is held any more. */
  end: () => void
  readonly [taken]: true
}

/** Whether another tab of this origin is there. */
const others = () => Object.keys(localStorage).some(key => key.startsWith(PREFIX) && !key.startsWith(LEFT) && key !== me)

/** Which was booked first, in the same way for every tab that asks. */
const bookedAt = ({ row }: Booked) => row[1] - keptFor(row[0])
const older = (a: Booked, b: Booked) => bookedAt(a) !== bookedAt(b) ? bookedAt(a) < bookedAt(b) : a.of < b.of

/** Books an ask whatever is booked already. Null when it cannot be written: other tabs would not know of it. */
function book (host: string): { ask: Ask, row: Row } | null {
  // No two of one tab at the same time: which is the older one is then never in doubt.
  const now = Date.now()
  last = now > last || last > now + AHEAD_MS ? now : last + 1
  const row: Row = [host, last + keptFor(host)]
  mine.add(row)
  const end = () => {
    if (mine.delete(row)) isThere()
  }
  try { save() } catch { end(); return null }
  return { ask: { host, end } as Ask, row }
}

/** An ended search is over at once, not at its next look. */
function pause (ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise(resolve => {
    const done = () => { clearTimeout(timer); signal?.removeEventListener('abort', done); resolve() }
    const timer = setTimeout(done, ms)
    signal?.addEventListener('abort', done, { once: true })
  })
}

/** Looks and books in one step: asks of this page that start side by side cannot all pass on the same free place. */
async function takeAsk (host: string, most: number, signal?: AbortSignal): Promise<Ask | null> {
  // The stop's own asks come first at every address, the open printer's above all: nothing here starts beside them.
  if (stopRunning()) return null
  const before = booked()
  if (!before || sum(before) + holds(host) > most || before.filter(b => b.row[0] === host).length >= MOST_PER_ADDRESS) return null
  const mineNow = book(host)
  if (!mineNow) return null
  // No other tab, or so far from the limit that four tabs could do the same in this moment and it would still hold.
  if (!others() || (sum(before) + holds(host)) * 4 <= most) return mineNow.ask
  await pause(SEEN_BY_TABS_MS, signal)
  // Another tab may have booked the same place: both see both now, the older booking stays and the other steps back.
  const now = booked()
  const own = { row: mineNow.row, of: me }
  if (!signal?.aborted && !stopRunning() && now && sum(now.filter(b => b.row !== mineNow.row && older(b, own))) + holds(host) <= most) return mineNow.ask
  mineNow.ask.end()
  return null
}

/** For an address a person has typed: it counts like any other, but is never held back. */
export function takeAskAnyway (host: string): Ask {
  return book(host)?.ask ?? { host, end: () => {} } as Ask
}

/** Waits until an ask at `host` fits, and books it. Null when the search was ended or `patience` ran out first. */
export async function untilAsk (host: string, { most = MOST_HELD, signal, patience = Infinity }: { most?: number, signal?: AbortSignal, patience?: number } = {}): Promise<Ask | null> {
  const end = Date.now() + patience
  while (!signal?.aborted) {
    const ask = await takeAsk(host, most, signal)
    if (ask) return ask
    if (Date.now() >= end) return null
    await pause(LOOK_AGAIN_MS, signal)
  }
  return null
}

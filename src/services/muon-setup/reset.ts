/**
 * "This printer was reset" (KAN-9466 server, KAN-9484 screens 2.22c, 2.22e,
 * 2.22g, 2.22h).
 *
 * The console keeps, for each account that could see a printer, a note when
 * the printer stops being linked at the printer itself: the name it had and
 * when. `GET /v1/printers` returns the caller's own notes as `resets`. This
 * module reads them through one typed function and answers the screens'
 * questions. It fails closed: a console without the field, a signed-out
 * browser, an error or a malformed answer is no notes, and no screen shows.
 *
 * A note says the link ended at the printer, which is a reset or an unlink at
 * its panel. The screens therefore show it only where the printer is also
 * un-set-up (2.22c, 2.22g), no longer in the account (2.22e) or set up again
 * (2.22h).
 */
import Vue from 'vue'
import { cloudApi } from '@/services/muon-cloud/api'
import { cloudState } from '@/services/muon-cloud/state'

export interface ResetNote {
  /** The printer's EndpointId, which is its id in the account. */
  printerId: string;
  /** The name it had. Never offered again as its name. */
  prevName: string;
  /** Seconds since the epoch. */
  resetAt: number;
}

const DAY = 86_400
const NOTE_MAX_NAME = 80

/** The notes of an answer of `GET /v1/printers`; anything unexpected is dropped. */
export function parseResets (body: unknown): ResetNote[] {
  const list = (body as { resets?: unknown } | null)?.resets
  if (!Array.isArray(list)) return []
  const out: ResetNote[] = []
  for (const item of list) {
    const r = item as Record<string, unknown> | null
    if (!r || r.was_reset !== true) continue
    if (typeof r.printer_id !== 'string' || !r.printer_id) continue
    if (typeof r.prev_name !== 'string' || !r.prev_name.trim()) continue
    if (typeof r.reset_at !== 'number' || !Number.isFinite(r.reset_at) || r.reset_at <= 0) continue
    out.push({ printerId: r.printer_id, prevName: r.prev_name.trim().slice(0, NOTE_MAX_NAME), resetAt: Math.floor(r.reset_at) })
  }
  return out
}

export const resetState = Vue.observable({ notes: [] as ResetNote[] })

/** The caller's notes now: [] on any failure (fail closed). */
export async function fetchResetNotes (): Promise<ResetNote[]> {
  try {
    return parseResets(await cloudApi.printers())
  } catch {
    return []
  }
}

/** Reads the notes into [[resetState]]. A failure clears them: a stale note must not outlive an account switch. */
export async function loadResetNotes (): Promise<void> {
  // Signed out: there is nothing to ask, and nothing to show.
  if (!cloudState.account) {
    resetState.notes = []
    return
  }
  resetState.notes = await fetchResetNotes()
}

export function noteFor (printerId: string | null | undefined): ResetNote | null {
  if (!printerId) return null
  return resetState.notes.find(n => n.printerId === printerId) ?? null
}

/** Forgets a note: the console first, then here. An error leaves it, so Forget can be tried again. */
export async function forgetResetNote (printerId: string): Promise<boolean> {
  try {
    await cloudApi.forgetPrinterReset(printerId)
  } catch {
    return false
  }
  resetState.notes = resetState.notes.filter(n => n.printerId !== printerId)
  return true
}

/** Puts a forgotten note back here, for Undo; the console's copy is gone, so it only returns for this page. */
export function restoreResetNote (note: ResetNote) {
  if (!resetState.notes.some(n => n.printerId === note.printerId)) resetState.notes = [...resetState.notes, note]
}

// ---- words -------------------------------------------------------------------------------

const two = (n: number) => String(n).padStart(2, '0')
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function dayStart (ms: number): number {
  const d = new Date(ms)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

/** "8 Dec". */
export function shortDate (atSeconds: number): string {
  const d = new Date(atSeconds * 1000)
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`
}

/** "14:20", in the browser's time zone. */
export function clock (atSeconds: number): string {
  const d = new Date(atSeconds * 1000)
  return `${two(d.getHours())}:${two(d.getMinutes())}`
}

/** "today at 14:20", "yesterday at 14:20" or "on 8 Dec". */
export function whenAt (atSeconds: number, nowMs = Date.now()): string {
  const days = Math.round((dayStart(nowMs) - dayStart(atSeconds * 1000)) / (DAY * 1000))
  if (days <= 0) return `today at ${clock(atSeconds)}`
  if (days === 1) return `yesterday at ${clock(atSeconds)}`
  return `on ${shortDate(atSeconds)}`
}

/** "today, 14:20", "yesterday, 14:20" or "on 8 Dec", for the card's note. */
export function whenShort (atSeconds: number, nowMs = Date.now()): string {
  const days = Math.round((dayStart(nowMs) - dayStart(atSeconds * 1000)) / (DAY * 1000))
  if (days <= 0) return `today, ${clock(atSeconds)}`
  if (days === 1) return `yesterday, ${clock(atSeconds)}`
  return `on ${shortDate(atSeconds)}`
}

/** 2.22c: "This was Newt. Reset today, 14:20." */
export function cardNote (note: ResetNote, nowMs = Date.now()): string {
  return `This was ${note.prevName}. Reset ${whenShort(note.resetAt, nowMs)}.`
}

/** 2.22g: the banner on the set-up page. */
export function bannerText (note: ResetNote, nowMs = Date.now()): { lead: string, rest: string } {
  return {
    lead: `This was ${note.prevName}.`,
    rest: `It was reset ${whenAt(note.resetAt, nowMs)}, so its name, Wi-Fi and files were cleared. Only you and people it was shared with can see this.`
  }
}

/** 2.22e: "Reset on 8 Dec · no longer in your account". */
export function oldCardLine (note: ResetNote): string {
  return `Reset on ${shortDate(note.resetAt)} · no longer in your account`
}

/** 2.22h: the toast. */
export function toastText (note: ResetNote, newName: string): string {
  return `${note.prevName} was reset and is now ${newName}`
}

/** 2.22h: "was Newt" on the card until the next day (local midnight after the set-up was first seen). */
export function wasTagVisible (seenMs: number, nowMs = Date.now()): boolean {
  return dayStart(nowMs) <= dayStart(seenMs)
}

// ---- 2.22g: the old name is not offered -------------------------------------------------

/** The note of the printer the set-up page is for, set by the banner while it is open. */
export const activeReset = Vue.observable({ note: null as ResetNote | null })

/** A name to suggest at "Name it": '' when it is the old name, so the printer's new suggestion or the person's own goes in. */
export function withoutOldName (name: string, old: string | null | undefined = activeReset.note?.prevName): string {
  if (!old) return name
  return name.trim().toLowerCase() === old.trim().toLowerCase() ? '' : name
}

// ---- 2.22h: once, and the tag ------------------------------------------------------------

const SEEN_KEY = 'muon.reset.seen'

interface SeenEntry { key: string, at: number }

function seenList (): SeenEntry[] {
  try {
    const raw = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]')
    return Array.isArray(raw) ? raw.filter(e => e && typeof e.key === 'string' && typeof e.at === 'number') : []
  } catch {
    return []
  }
}

const seenKey = (note: ResetNote) => `${note.printerId}:${note.resetAt}`

/** When this browser first saw the printer set up again after the reset (ms), or null. */
export function firstSeenBack (note: ResetNote): number | null {
  return seenList().find(e => e.key === seenKey(note))?.at ?? null
}

/** Notes that this browser saw the printer set up again. Returns true the first time only. */
export function noteSeenBack (note: ResetNote, nowMs = Date.now()): boolean {
  if (firstSeenBack(note) !== null) return false
  try {
    const kept = seenList().filter(e => nowMs - e.at < 40 * DAY * 1000)
    localStorage.setItem(SEEN_KEY, JSON.stringify([...kept, { key: seenKey(note), at: nowMs }]))
  } catch { /* storage full or blocked: the toast may show again */ }
  return true
}

const TOASTED_KEY = 'muon.reset.toasted'

export function toastShown (note: ResetNote): boolean {
  try {
    return (JSON.parse(localStorage.getItem(TOASTED_KEY) ?? '[]') as string[]).includes(seenKey(note))
  } catch {
    return false
  }
}

export function markToastShown (note: ResetNote) {
  try {
    const list = (JSON.parse(localStorage.getItem(TOASTED_KEY) ?? '[]') as string[]).slice(-50)
    localStorage.setItem(TOASTED_KEY, JSON.stringify([...list, seenKey(note)]))
  } catch { /* the toast may show again */ }
}

/** "Ready · was Newt": the card's line with the tag, while the tag is due. */
export function withWasTag (line: string, printerId: string | null | undefined, nowMs = Date.now()): string {
  const note = noteFor(printerId)
  if (!note) return line
  const seen = firstSeenBack(note)
  if (seen === null || !wasTagVisible(seen, nowMs)) return line
  return `${line} · was ${note.prevName}`
}

/**
 * What Control says about hand moves while Klipper is the one deciding (KAN-2606).
 *
 * Klipper is the safety guard: it blocks what it must, and Control adds no
 * limits of its own. This only reflects the printer:
 *
 * - A press that comes while the last move is still in flight (its script
 *   hasn't returned, or the head hasn't been reported there) is HELD, not
 *   refused: one place, the latest press replaces it, and it goes the moment
 *   the printer is ready. It is dropped after HOLD_MS, and then says so; it
 *   is never lost quietly.
 * - When Klipper refuses a move or a home (a 400 with its own words, "Move
 *   out of range", "Must home axis first"), the reason is kept here to show
 *   next to the controls, and cleared by the next move that goes.
 */
import Vue from 'vue'

/** What stands in for the toolhead's controls, on every surface, while a print runs (KAN-2606). */
export const MOVE_OFF_WHILE_PRINTING = 'Moving the toolhead is off while printing.'

/** How long a held press waits for the printer, ms. */
export const HOLD_MS = 4000
/** How long Klipper's reason stays beside the controls when nobody presses anything, ms. */
export const NOTICE_MS = 12000
const POLL_MS = 100

/** What the keys and notes read; reactive. */
export const handState = Vue.observable({
  /** A press is waiting for the printer. */
  held: false,
  /** What to tell the person ('' for nothing): Klipper's reason, or that a held press ran out of time. */
  notice: '',
  /** 'refused' (Klipper said no) or 'dropped' (the press waited too long). */
  noticeKind: '' as '' | 'refused' | 'dropped'
})

/** Counts the hand moves and homes sent, so a held press can tell whether it went. */
export const sentCount = { n: 0 }

/** A hand move or home has just been sent: whatever was said about the last one is old. */
export function noteSent () {
  sentCount.n++
  clearNotice()
}

interface Held { run: () => void, ready: () => boolean, at: number, printer: string }
let pending: Held | null = null
let timer: ReturnType<typeof setInterval> | null = null
let noticeTimer: ReturnType<typeof setTimeout> | null = null
/** The time the press being retried was first made, so a retry inside the pump never extends its wait. */
let retrying: number | null = null

function stopPump () {
  if (timer !== null) clearInterval(timer)
  timer = null
}

function pump () {
  const held = pending
  if (!held) { stopPump(); return }
  const now = Date.now()
  if (now - held.at >= HOLD_MS) {
    clearHeld()
    sayNotice('That press waited too long for the printer, so it was not sent. Press it again.', 'dropped')
    return
  }
  if (!held.ready()) return
  pending = null
  handState.held = false
  stopPump()
  retrying = held.at
  try { held.run() } finally { retrying = null }
}

/**
 * Hold a press until `ready()` says the printer can take it. One press only: a newer one replaces it.
 * `run` makes the whole press again, with every check, so what was true when it was made is read afresh.
 */
export function holdPress (printer: string, run: () => void, ready: () => boolean) {
  clearNotice()
  pending = { run, ready, at: retrying ?? Date.now(), printer }
  handState.held = true
  if (timer === null) timer = setInterval(pump, POLL_MS)
}

/** Nothing is waiting any more (control lost, another printer, a print began). */
export function clearHeld (printer?: string) {
  if (printer !== undefined && pending && pending.printer !== printer) return
  pending = null
  handState.held = false
  stopPump()
}

/** Is a press waiting? */
export function isHeld (): boolean { return pending !== null }

function sayNotice (text: string, kind: 'refused' | 'dropped') {
  if (noticeTimer !== null) clearTimeout(noticeTimer)
  handState.notice = text
  handState.noticeKind = kind
  noticeTimer = setTimeout(clearNotice, NOTICE_MS)
}

export function clearNotice () {
  if (noticeTimer !== null) clearTimeout(noticeTimer)
  noticeTimer = null
  handState.notice = ''
  handState.noticeKind = ''
}

/**
 * Klipper turned a move or home down: its words, as they came, with the
 * request's own wrapper (a JSON-looking message, "!! ") taken off.
 */
export function noteKlipperRefusal (message: unknown) {
  let text = typeof message === 'string' ? message : ''
  try {
    const parsed = JSON.parse(text.replace(/'/g, '"')) as { message?: unknown }
    if (typeof parsed?.message === 'string') text = parsed.message
  } catch { /* plain text already */ }
  text = text.replace(/^[!\s]+/, '').trim()
  sayNotice(text || 'Klipper did not accept that move.', 'refused')
}

/** Scripts a control sent on its own send path, waiting for their answer: a refusal of one is shown beside the controls. */
const sentByControls = new Map<string, number>()
const MARK_MS = 120000

/** A control's own move or home is about to be sent as `script`: if Klipper refuses it, the reason shows beside the controls, not as a toast. */
export function markHandScript (script: string) {
  const now = Date.now()
  sentByControls.forEach((at, key) => { if (now - at > MARK_MS) sentByControls.delete(key) })
  sentByControls.set(script, now)
}

/** Was this script sent by a control's own move or home (marked just before it went)? Taking the mark off: the answer is read once. Console, palette and macro scripts are never marked. */
export function isHandMoveScript (script: unknown): boolean {
  return typeof script === 'string' && sentByControls.delete(script)
}

/** Starts on the printer Control is on, over its own connection, through the one check (guard.ts). */
import { SocketActions } from '@/api/socketActions'
import Vue from 'vue'
import { EventBus } from '@/eventBus'
import { guardedStart, PAUSED_MESSAGE, QUEUE_RUNNING_MESSAGE, RUNNING_MESSAGE, START_PENDING_MESSAGE } from './guard'
import { typedIsResume } from './typed'
import { openPrinter, sendStop, stopShown, stopState, type StopTarget } from '@/services/control/emergency-stop'
import { notConfirmedLast, notConfirmedYet, OR_ELSE } from '@/components/layout/stop-words'
import { noteEmergencyStop } from '@/services/recovery/estop'
import { pageWaitsFor } from '@/router/printerSlugSource'

export interface SelectedStartOptions {
  /** The printer selected now (its address): read again after the check, so a switch sends nothing. */
  printer: () => string;
  /** The caller's own gates, asked again after the check. */
  still?: () => boolean;
}

/** A second press while the first is still being asked: nothing more is sent, and it says why. */
const sayStartPending = () => { EventBus.$emit(START_PENDING_MESSAGE, { type: 'warning', timeout: 5000 }) }

/** Makes the start call if the printer allows it, else says why. True when the call was made. */
async function startSelected (send: () => unknown, options: SelectedStartOptions, running?: string): Promise<boolean> {
  const key = options.printer()
  const outcome = await guardedStart({
    key,
    running,
    still: () => options.printer() === key && !pageWaitsFor() && (options.still?.() ?? true),
    start: send
  })
  if (outcome.kind === 'held') EventBus.$emit(outcome.message, { type: 'error', timeout: 5000 })
  if (outcome.kind === 'pending') sayStartPending()
  if (outcome.kind !== 'sent') return false
  // The printer's answer is not waited for: a refusal is shown by the connection itself.
  outcome.done.catch(() => {})
  return true
}

/**
 * Both resolve as soon as the call is made. The socket's own promise is kept
 * inside `start`, so a second press is ignored until the printer answers.
 */
export function startPrintOnSelected (filename: string, options: SelectedStartOptions): Promise<boolean> {
  return startSelected(() => SocketActions.printerPrintStart(filename), options)
}

export function startQueueOnSelected (options: SelectedStartOptions): Promise<boolean> {
  return startSelected(() => SocketActions.serverJobQueueStart(), options, QUEUE_RUNNING_MESSAGE)
}

/** For a path that refuses on what the screen shows, before anything is read: says why, in the same words. */
export function sayPrintHeld (screen: { printerPrinting: boolean, printerPaused: boolean }) {
  const message = screen.printerPaused ? PAUSED_MESSAGE : screen.printerPrinting ? RUNNING_MESSAGE : ''
  if (message) EventBus.$emit(message, { type: 'error', timeout: 5000 })
}

/**
 * A typed submission that starts a print: sent whole or not at all. True when
 * it was sent. M24 with no file named is a resume on a paused print: always
 * decided by the printer's own answer, never by what the screen shows, which
 * may be behind (the print cancelled elsewhere makes it a start).
 */
export async function sendTypedStart (script: string, send: () => unknown, options: SelectedStartOptions): Promise<boolean> {
  const resume = typedIsResume(script)
  const key = options.printer()
  const same = () => options.printer() === key && !pageWaitsFor() && (options.still?.() ?? true)
  const outcome = await guardedStart({ key, still: same, start: send })
  if (outcome.kind === 'sent') {
    outcome.done.catch(() => {})
    return true
  }
  if (outcome.kind === 'pending') sayStartPending()
  if (outcome.kind !== 'held') return false
  // Paused, the printer says: the resume goes, whole.
  if (resume && outcome.why === 'paused' && same()) {
    send()
    return true
  }
  EventBus.$emit(outcome.message, { type: 'error', timeout: 5000 })
  return false
}

export const ONLY_STOP_MESSAGE = 'Only the emergency stop was sent.'
export const NOTHING_SENT_MESSAGE = `Nothing was sent. ${OR_ELSE}`

/** What is said where a script was replaced by the stop, from what has become of the stop so far. */
function stopOnlyWords (): string {
  const { phase, trying, nothingSent, printerName } = stopState
  if (phase === 'sending' || (phase === 'failed' && trying)) return notConfirmedYet(printerName)
  if (phase === 'none' || (phase === 'failed' && nothingSent)) return NOTHING_SENT_MESSAGE
  return ONLY_STOP_MESSAGE
}

/**
 * Says what became of the stop just pressed for `target`, and again each time that changes, until the press is over.
 * `last` is true of the words nothing follows. Call it in the same step as `sendStop`. Only StopNotice ever says that a
 * printer stopped.
 */
export function followStopWords (target: StopTarget | null, say: (words: string, last: boolean) => void) {
  // No printer to send to: nothing leaves, and the stop's state may still be another press's.
  if (!target) return say(NOTHING_SENT_MESSAGE, true)
  const press = stopShown()
  const name = stopState.printerName
  const over = () => stopState.phase !== 'sending' && !(stopState.phase === 'failed' && stopState.trying)
  let said = ''
  const tell = () => {
    const words = stopOnlyWords()
    if (words !== said) say(said = words, over())
  }
  tell()
  if (over()) return
  const watcher = new Vue()
  const unwatch = watcher.$watch(() => [stopState.phase, stopState.trying, stopState.why, stopState.nothingSent, stopState.printerName].join('|'), () => {
    // Another press has the notice, or it was put away: nothing more is known of this one, and "still trying" must not
    // be what stays.
    const gone = stopShown() !== press || stopState.phase === 'idle'
    if (gone) say(notConfirmedLast(name), true)
    else tell()
    if (gone || over()) {
      unwatch()
      watcher.$destroy()
    }
  })
}

/**
 * A typed or stored submission with an emergency stop in it, or a line that
 * looks like one (`typedIsStop`): the real stop is pressed, every way, and
 * nothing of the text is sent, not even a bare M112 (KAN-14047). A script once
 * written can still arrive much later, when a lost connection comes back; if
 * the stop did not get through, its other lines would then run.
 */
export function sendTypedStop (script: string, how: { store: Parameters<typeof openPrinter>[0], entry: (message: string) => void, said?: (words: string) => void }) {
  const target = openPrinter(how.store)
  sendStop(target)
  // Auto-recovery must not restart what a person stopped (KAN-9069).
  noteEmergencyStop()
  how.entry(script)
  followStopWords(target, (words, last) => {
    how.entry(words)
    how.said?.(words)
    // While the press lasts the stop's own notice says it: only the last words are a toast.
    if (last) EventBus.$emit(words, { type: 'warning', timeout: 0 })
  })
}

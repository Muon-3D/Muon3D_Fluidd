/** Starts on the printer Control is on, over its own connection, through the one check (guard.ts). */
import { SocketActions } from '@/api/socketActions'
import { EventBus } from '@/eventBus'
import { guardedStart, PAUSED_MESSAGE, QUEUE_RUNNING_MESSAGE, RUNNING_MESSAGE } from './guard'
import { typedIsResume, typedIsOnlyStop, typedLooksLikeStop } from './typed'
import { openPrinter, sendStop } from '@/services/control/emergency-stop'
import { noteEmergencyStop } from '@/services/recovery/estop'

export interface SelectedStartOptions {
  /** The printer selected now (its address): read again after the check, so a switch sends nothing. */
  printer: () => string;
  /** The caller's own gates, asked again after the check. */
  still?: () => boolean;
}

export const START_PENDING_MESSAGE = 'A start is already on its way.'

/** A second press while the first is still being asked: nothing more is sent, and it says why. */
const sayStartPending = () => { EventBus.$emit(START_PENDING_MESSAGE, { type: 'warning', timeout: 5000 }) }

/** Makes the start call if the printer allows it, else says why. True when the call was made. */
async function startSelected (send: () => unknown, options: SelectedStartOptions, running?: string): Promise<boolean> {
  const key = options.printer()
  const outcome = await guardedStart({
    key,
    running,
    still: () => options.printer() === key && (options.still?.() ?? true),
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

export interface TypedStartOptions extends SelectedStartOptions {
  /** What the screen shows: an M24 on a paused print is a resume, and goes as resume does. */
  paused: () => boolean;
}

/**
 * A typed submission that starts a print: sent whole or not at all. True when
 * it was sent.
 */
export async function sendTypedStart (script: string, send: () => unknown, options: TypedStartOptions): Promise<boolean> {
  const resume = typedIsResume(script)
  if (resume && options.paused()) {
    send()
    return true
  }
  const key = options.printer()
  const same = () => options.printer() === key && (options.still?.() ?? true)
  const outcome = await guardedStart({ key, still: same, start: send })
  if (outcome.kind === 'sent') {
    outcome.done.catch(() => {})
    return true
  }
  if (outcome.kind === 'pending') sayStartPending()
  if (outcome.kind !== 'held') return false
  // The printer says paused where the screen did not yet: the same resume.
  if (resume && outcome.why === 'paused' && same()) {
    send()
    return true
  }
  EventBus.$emit(outcome.message, { type: 'error', timeout: 5000 })
  return false
}

export const ONLY_STOP_MESSAGE = 'Only the emergency stop was sent.'

/**
 * A typed submission with an emergency stop in it. The real stop goes first,
 * every way, as the button is pressed: the printer runs one script at a time,
 * so an M112 inside a script can wait minutes behind heating or homing. A
 * script the printer reads an M112 in then follows, whole and unchanged, with
 * no start check. One it would not read, or one that cannot be sent, stays
 * unsent. False when the text was left unsent for that reason.
 */
export function sendTypedStop (script: string, how: { canSend: boolean, send: () => unknown, store: Parameters<typeof openPrinter>[0], entry: (message: string) => void }): boolean {
  const alone = typedIsOnlyStop(script)
  sendStop(openPrinter(how.store))
  if (!alone && how.canSend && !typedLooksLikeStop(script)) {
    // Auto-recovery must not restart what a person stopped (KAN-9069).
    noteEmergencyStop()
    how.send()
    return true
  }
  how.entry(script)
  if (alone) return true
  how.entry(ONLY_STOP_MESSAGE)
  EventBus.$emit(ONLY_STOP_MESSAGE, { type: 'warning', timeout: 0 })
  return false
}

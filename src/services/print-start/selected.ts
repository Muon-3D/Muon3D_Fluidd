/** Starts on the printer Control is on, over its own connection, through the one check (guard.ts). */
import { SocketActions } from '@/api/socketActions'
import { EventBus } from '@/eventBus'
import { guardedStart } from './guard'

export interface SelectedStartOptions {
  /** The printer selected now (its address): read again after the check, so a switch sends nothing. */
  printer: () => string;
  /** The caller's own gates, asked again after the check. */
  still?: () => boolean;
}

/** Makes the start call if the printer allows it, else says why. True when the call was made. */
async function startSelected (send: () => unknown, options: SelectedStartOptions): Promise<boolean> {
  const key = options.printer()
  const outcome = await guardedStart({
    key,
    still: () => options.printer() === key && (options.still?.() ?? true),
    start: send
  })
  if (outcome.kind === 'held') EventBus.$emit(outcome.message, { type: 'error', timeout: 5000 })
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
  return startSelected(() => SocketActions.serverJobQueueStart(), options)
}

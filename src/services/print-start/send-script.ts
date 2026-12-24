/**
 * The one way a G-code script leaves Control for the printer (KAN-13311):
 * buttons, macros, prompts and typed lines all go through here, so the stop and
 * start rules hold for every one of them. A script is never taken apart.
 */
import { SocketActions } from '@/api/socketActions'
import { openPrinter } from '@/services/control/emergency-stop'
import { sendTypedStart, sendTypedStop } from './selected'
import { typedHasStop, typedLooksLikeStop, typedStartsPrint } from './typed'

export interface ScriptHow {
  store: Parameters<typeof openPrinter>[0];
  /** The console line: called when the script leaves, or with what was done instead. */
  echo?: (line: string) => void;
  /** False when a script cannot be sent from here; an emergency stop still goes. */
  canSend?: boolean;
  /** The caller's own gates, asked again after a start has been checked. */
  still?: () => boolean;
}

export interface ScriptSent {
  /** False when a start was not allowed. A promise while the printer is being asked. */
  sent: boolean | Promise<boolean>;
  /** Only the emergency stop went: the script was left unsent. */
  stopOnly: boolean;
  /** The printer's answer, as SocketActions gives it; undefined when nothing was sent. */
  answer: Promise<unknown> | undefined;
}

/**
 * `args` are printerGcodeScript's own. An ordinary script leaves at once, in
 * the same tick, with nothing asked. One with an M112 is preceded by the real
 * stop, one that only looks like it is replaced by the stop, and one that
 * starts a print is checked against the printer first.
 */
export function sendScript (how: ScriptHow, ...args: Parameters<typeof SocketActions.printerGcodeScript>): ScriptSent {
  const [script] = args
  let answer: Promise<unknown> | undefined
  const post = () => {
    answer = SocketActions.printerGcodeScript(...args)
    how.echo?.(script)
    return answer
  }

  if (typedHasStop(script) || typedLooksLikeStop(script)) {
    const whole = sendTypedStop(script, { canSend: how.canSend ?? true, send: post, store: how.store, entry: line => how.echo?.(line) })
    return { sent: true, stopOnly: !whole, answer }
  }

  if (typedStartsPrint(script)) {
    const sent = sendTypedStart(script, post, {
      printer: () => how.store.state.config?.apiUrl ?? '',
      paused: () => String(how.store.getters?.['printer/getPrinterState'] ?? '').toLowerCase() === 'paused',
      still: how.still
    })
    return { sent, stopOnly: false, answer: sent.then(ok => ok ? answer : undefined) }
  }

  post()
  return { sent: true, stopOnly: false, answer }
}

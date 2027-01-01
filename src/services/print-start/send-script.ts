/**
 * The one way a G-code script leaves Control for the printer (KAN-13311):
 * buttons, macros, prompts and typed lines all go through here, so the stop and
 * start rules hold for every one of them. A script is never taken apart.
 */
import { numberDrafts } from '@/services/control/number-drafts'
import { SocketActions } from '@/api/socketActions'
import { openPrinter } from '@/services/control/emergency-stop'
import { sendTypedStart, sendTypedStop } from './selected'
import { typedIsStop, typedStartsPrint } from './typed'

export interface ScriptHow {
  store: Parameters<typeof openPrinter>[0];
  /** The console line: called when the script leaves, or with what was done instead. */
  echo?: (line: string) => void;
  /** The caller's own gates, asked again after a start has been checked. */
  still?: () => boolean;
  /** Where only the stop went: what became of it, and again when that changes. */
  said?: (words: string) => void;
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
 * the same tick, with nothing asked. One with an M112, or a line that looks
 * like it, is replaced by the real stop (KAN-14047), and one that starts a
 * print is checked against the printer first.
 */
export function sendScript (how: ScriptHow, ...args: Parameters<typeof SocketActions.printerGcodeScript>): ScriptSent {
  const [script] = args
  let answer: Promise<unknown> | undefined
  const post = () => {
    answer = SocketActions.printerGcodeScript(...args)
    numberDrafts.active?.check(script)
    how.echo?.(script)
    return answer
  }

  if (typedIsStop(script)) {
    sendTypedStop(script, { store: how.store, entry: line => how.echo?.(line), said: how.said })
    return { sent: true, stopOnly: true, answer }
  }

  if (typedStartsPrint(script)) {
    const sent = sendTypedStart(script, post, {
      printer: () => how.store.state.config?.apiUrl ?? '',
      still: how.still
    })
    return { sent, stopOnly: false, answer: sent.then(ok => ok ? answer : undefined) }
  }

  post()
  return { sent: true, stopOnly: false, answer }
}

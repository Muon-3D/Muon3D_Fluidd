/**
 * Before anything takes a printer's connections down to make them afresh, by itself or by a press: they may be the only
 * way an emergency stop has, and it needs them for seconds only (KAN-13413). So the new connection waits for the stop.
 * The stop itself never waits for this, or for anything else here.
 */
import { stopRunning } from './emergency-stop'

const LOOK_MS = 250
/** Far longer than a stop lives (CANCEL_AFTER_MS, ASKS_FOR_MS): only one pressed again and again reaches it. */
const LONGEST_MS = 60_000

/** Said where a connection was not made afresh because a stop was still going out. */
export const STOP_STILL_SENT = 'The emergency stop is still being sent. Try again once that is done.'

/** Until no stop runs any more. False when the connection is no longer `wanted`, or that took too long. */
export async function stopsOver (wanted: () => boolean = () => true, until = Date.now() + LONGEST_MS): Promise<boolean> {
  while (stopRunning()) {
    if (!wanted() || Date.now() > until) return false
    await new Promise(resolve => setTimeout(resolve, LOOK_MS))
  }
  return wanted()
}

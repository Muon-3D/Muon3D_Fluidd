/**
 * Before Control loads its page afresh, or leaves it, without a person's press: a stop's later tries and the words of what
 * became of it live in the page, and both end with it (KAN-13866). Files fail, and new versions come, at any time; the stop
 * itself never waits for this.
 */
import { stopsOver } from './after-stops'
import { stopMarks, stopState } from './emergency-stop'
import { stopRunning } from './stop-running'

const LOOK_MS = 250

/**
 * A stop is still being sent, or its answer is on the page: its notice ("Stopped" goes by itself after seconds, a failure
 * when it is closed), or a card that says "NOT stopped", which the next stop that is confirmed takes away.
 */
export const stopOrItsAnswer = (): boolean =>
  stopRunning() || stopState.phase !== 'idle' || Object.keys(stopMarks.failed).length > 0

/**
 * The one step for that. With no stop the page goes at once, in this call; otherwise once none runs and its notice is gone,
 * however long that is. `go` runs in the same step as the last look, so no press can come between. False, and the page
 * stays, only when it is no longer `wanted`. Never put a person's own press behind this.
 */
export async function leavePageAfterStops (go: () => unknown, wanted: () => boolean = () => true): Promise<boolean> {
  while (stopOrItsAnswer()) {
    if (!await stopsOver(wanted, Infinity)) return false
    if (stopOrItsAnswer()) await new Promise(resolve => setTimeout(resolve, LOOK_MS))
  }
  if (!wanted()) return false
  go()
  return true
}

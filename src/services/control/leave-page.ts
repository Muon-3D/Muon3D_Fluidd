/**
 * Before Control loads its page afresh, or leaves it, without a person's press: a stop's later tries and the words of what
 * became of it live in the page, and both end with it (KAN-13866). Files fail, and new versions come, at any time; the stop
 * itself never waits for this.
 */
import Vue from 'vue'
import { stopsOver } from './after-stops'
import { stopAnswerShown, stopRunning } from './stop-running'

const LOOK_MS = 250

/**
 * A stop is still being sent, or its answer is on the page: its notice ("Stopped" goes by itself after seconds, a failure
 * when it is closed), or a card that says "NOT stopped", which the next stop that is confirmed takes away.
 */
export const stopOrItsAnswer = (): boolean =>
  stopRunning() || stopAnswerShown()

/** How many loads of the page wait now. RegisterServiceWorker.vue then offers Reload: a person need not wait for them. */
export const pageLoads = Vue.observable({ waiting: 0, missed: 0 })

/** Something could not be opened because the page still has to load again: said once more, also if the toast was closed. */
export function missedWhileWaiting (): void {
  if (pageLoads.waiting) pageLoads.missed++
}

/**
 * With no stop `go` runs at once, in this call; otherwise once none runs and its answer is gone, however long that is. It
 * runs in the same step as the last look, so no press can come between. False, and nothing done, only when it is no longer
 * `wanted`. Never put a person's own press behind this.
 */
export async function afterStopsAndAnswers (go: () => unknown, wanted: () => boolean = () => true): Promise<boolean> {
  while (stopOrItsAnswer()) {
    if (!await stopsOver(wanted, Infinity)) return false
    if (stopOrItsAnswer()) await new Promise(resolve => setTimeout(resolve, LOOK_MS))
  }
  if (!wanted()) return false
  go()
  return true
}

/** The one step before the page is loaded afresh. While it has to wait, the page says so and offers Reload. */
export async function leavePageAfterStops (go: () => unknown, wanted: () => boolean = () => true): Promise<boolean> {
  if (!stopOrItsAnswer()) return afterStopsAndAnswers(go, wanted)
  pageLoads.waiting++
  try {
    return await afterStopsAndAnswers(go, wanted)
  } finally {
    pageLoads.waiting--
  }
}

/**
 * Which presses of the emergency stop may still be sending. It imports nothing of Control's own, so whatever has to ask
 * can do so without joining the stop's imports. services/control/emergency-stop.ts alone adds and removes a press.
 */
export const running = new Set<object>()

/**
 * Whether any press may still be sending, whichever printer the notice is about: after a second printer's stop, `stopState`
 * says nothing of the first one's. Asked before a connection is taken down (switch-busy.ts, bluetooth-way.ts); a stop never
 * asks it. A press ends by itself within CANCEL_AFTER_MS, or ASKS_FOR_MS where it asks first.
 */
export function stopRunning (): boolean {
  return running.size > 0
}

/** Whether a stop's answer is on the page. Told by emergency-stop.ts, without which there is no stop and no answer. */
let answerOnPage = () => false

export function setStopAnswerSource (source: () => boolean): void {
  answerOnPage = source
}

export function stopAnswerShown (): boolean {
  return answerOnPage()
}

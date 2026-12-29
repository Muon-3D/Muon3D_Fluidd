/**
 * Whether the console has answered, on the network the page is on now, that this browser holds no session: "no session", or
 * a refusal. A check that failed for lack of network, or has not come back, is no answer (KAN-14730). For words only.
 */
let answered = false

export const noteNoSession = () => { answered = true }
export const noSessionAnswered = () => answered
/** Another network: what was answered before is asked again before it counts. */
export const forgetSessionAnswer = () => { answered = false }

if (typeof window !== 'undefined') {
  window.addEventListener('offline', forgetSessionAnswer)
  window.addEventListener('online', forgetSessionAnswer)
  ;(navigator as { connection?: EventTarget }).connection?.addEventListener?.('change', forgetSessionAnswer)
}

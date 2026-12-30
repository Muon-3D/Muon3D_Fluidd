import { watchEffect } from 'vue'
import { onStopPressed } from '@/services/print-start/interrupt'

/**
 * A menu stays this long after the last press on its own stop: a second press in a hurry is then a second stop, and never
 * a press on whatever lies under the menu.
 */
export const STOP_HOLD_MS = 600

/** What the fingers that are down now landed on. Only looked at. */
let fingers: EventTarget[] = []
const touched = (event: TouchEvent) => { fingers = Array.from(event.touches ?? [], finger => finger.target) }
for (const type of ['touchstart', 'touchend', 'touchcancel'] as const) {
  document.addEventListener(type, touched, { capture: true, passive: true })
}

const fingerOnStopRow = () => fingers.some(on => on instanceof Element && on.isConnected && !!on.closest('[data-stop-row]'))

/**
 * Closes a layer as a stop is pressed elsewhere. Returns what a layer with a stop row of its own calls as that row is
 * pressed: it then closes STOP_HOLD_MS after the last such press, and is left alone meanwhile. Nothing here sends, and
 * nothing it does can throw at whoever sends.
 */
export function closeOnStop (open: () => boolean, close: () => void): (after?: () => void) => void {
  let held: ReturnType<typeof setTimeout> | undefined
  const shut = (how: () => void) => {
    try { how() } catch (error) { console.error(error) }
  }
  const letGo = () => {
    clearTimeout(held)
    held = undefined
  }
  // The existing hook queues each callback separately after the synchronous sends.
  watchEffect(cleanup => {
    if (!open()) return
    const off = onStopPressed(() => {
      if (held === undefined && !fingerOnStopRow()) shut(close)
    })
    // Closed by hand, or gone: nothing is left to close later.
    cleanup(() => {
      off()
      letGo()
    })
  })
  return (after = close) => {
    try {
      if (!open()) return
      letGo()
      held = setTimeout(() => {
        held = undefined
        shut(after)
      }, STOP_HOLD_MS)
    } catch (error) {
      console.error(error)
    }
  }
}

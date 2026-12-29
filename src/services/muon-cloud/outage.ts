import { ref } from 'vue'

/**
 * Whether the Muon3D service is out of reach right now, so a Bluetooth open
 * skips every cloud call instead of waiting each one out. True when the browser
 * says it is offline (DevTools Offline, no network), or when the service's last
 * request failed with no answer (status 0) while the browser still says online
 * (a real outage, a captive network). Any answer from the service clears it.
 */
const OUTAGE_MEMORY_MS = 60_000
const failedAt = ref(0)
let expiry: ReturnType<typeof setTimeout> | undefined

export function noteCloudUnreachable () {
  failedAt.value = Date.now()
  // Refresh an open menu even if there is no further request. Readers still
  // check the clock in case the browser suspended the timer.
  clearTimeout(expiry)
  expiry = setTimeout(noteCloudReached, OUTAGE_MEMORY_MS)
}

export function noteCloudReached () {
  clearTimeout(expiry)
  expiry = undefined
  failedAt.value = 0
}

export function cloudUnreachable (): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true
  return failedAt.value > 0 && Date.now() - failedAt.value < OUTAGE_MEMORY_MS
}

/** For tests. */
export function resetCloudOutage () {
  noteCloudReached()
}

import { ref, type Ref } from 'vue'

/**
 * Whether the Muon3D service is out of reach right now, so a Bluetooth open
 * skips every cloud call instead of waiting each one out. True when the browser
 * says it is offline (DevTools Offline, no network), or when the service's last
 * request failed with no answer (status 0) while the browser still says online
 * (a real outage, a captive network). Any answer from the service clears it.
 */
const OUTAGE_MEMORY_MS = 60_000
let failedAt = 0

function remainingMs () {
  return failedAt ? failedAt + OUTAGE_MEMORY_MS - Date.now() : 0
}

// Only the product menu subscribes. Connection and retry decisions still
// read the clock on demand, without acquiring a new reactive dependency.
let recentMiss: Ref<boolean> | undefined
let expiry: ReturnType<typeof setTimeout> | undefined

function refreshMiss () {
  if (!recentMiss) return
  clearTimeout(expiry)
  const remaining = remainingMs()
  recentMiss.value = remaining > 0
  if (remaining > 0) expiry = setTimeout(refreshMiss, remaining)
}

export function recentCloudMiss (): boolean {
  if (!recentMiss) {
    recentMiss = ref(false)
    refreshMiss()
  }
  return recentMiss.value
}

export function noteCloudUnreachable () {
  failedAt = Date.now()
  refreshMiss()
}

export function noteCloudReached () {
  if (!failedAt) return
  failedAt = 0
  refreshMiss()
}

export function cloudUnreachable (): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true
  return remainingMs() > 0
}

/** For tests. */
export function resetCloudOutage () {
  noteCloudReached()
}

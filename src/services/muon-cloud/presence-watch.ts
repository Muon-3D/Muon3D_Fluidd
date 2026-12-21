/**
 * Keeps "On this network" true (KAN-12454, KAN-12455).
 *
 * The service's same-network list lapses (`local-presence.ts`), so something has to read it again, and read it at once
 * when the network under the page changes: a different Wi-Fi (`navigator.connection` change), the network lost or
 * back (`offline`, `online`), or the tab shown again after any of that happened unseen (`visibilitychange`).
 *
 * `watchPresence` is counted: every page that shows printers asks for it, the first starts it, the last stops it, and
 * stopping removes every listener and timer.
 */
import { forgetSecureReach } from '@/services/secure-origin/hosted'
import { visibleInterval } from '@/util/visible-interval'
import { invalidateCloudNearby, refreshCloudNearby, refreshKnownPrinters } from './discovery'
import { CLOUD_NEARBY_REFRESH_MS, presenceState } from './local-presence'

/** How often the clock the list's age is judged by moves, ms: the longest a lapsed list can stay on screen. */
export const PRESENCE_CLOCK_MS = 10_000

interface Connection extends EventTarget {
  type?: string;
}

function connection (): Connection | undefined {
  return typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { connection?: Connection }).connection
}

let watchers = 0
let stopAll: (() => void) | null = null

function begin (): () => void {
  const tick = () => { presenceState.now = Date.now() }
  const readAgain = () => {
    tick()
    refreshCloudNearby().catch(() => {})
  }
  // The network changed: nothing remembered about the old one is evidence about this one.
  const changed = () => {
    presenceState.online = navigator.onLine
    tick()
    invalidateCloudNearby()
    forgetSecureReach()
    if (!navigator.onLine) return
    refreshCloudNearby().catch(() => {})
    refreshKnownPrinters().catch(() => {})
  }
  const onVisible = () => {
    if (document.visibilityState !== 'visible') return
    presenceState.online = navigator.onLine
    readAgain()
    refreshKnownPrinters().catch(() => {})
  }

  presenceState.online = navigator.onLine
  tick()
  window.addEventListener('online', changed)
  window.addEventListener('offline', changed)
  document.addEventListener('visibilitychange', onVisible)
  const link = connection()
  link?.addEventListener('change', changed)
  const clock = window.setInterval(tick, PRESENCE_CLOCK_MS)
  const stopRefresh = visibleInterval(readAgain, CLOUD_NEARBY_REFRESH_MS)

  return () => {
    window.removeEventListener('online', changed)
    window.removeEventListener('offline', changed)
    document.removeEventListener('visibilitychange', onVisible)
    link?.removeEventListener('change', changed)
    window.clearInterval(clock)
    stopRefresh()
  }
}

/** Starts watching (once, however many ask). Returns the function that ends this caller's interest. */
export function watchPresence (): () => void {
  if (watchers++ === 0) stopAll = begin()
  let stopped = false
  return () => {
    if (stopped) return
    stopped = true
    if (--watchers === 0) {
      stopAll?.()
      stopAll = null
    }
  }
}

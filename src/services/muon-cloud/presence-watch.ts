/**
 * Keeps "On this network" true (KAN-12454, KAN-12455).
 *
 * The service's same-network list lapses (`local-presence.ts`), so something has to read it again, and read it at once
 * when the network under the page changes: the network lost or back (`offline`, `online`), a different link
 * (`navigator.connection` change), or the tab shown again after any of that happened unseen (`visibilitychange`).
 *
 * `watchPresence` is counted: every page that shows printers asks for it, the first starts it, the last stops it, and
 * stopping removes every listener and timer.
 */
import { forgetSecureReach } from '@/services/secure-origin/hosted'
import { invalidateCloudNearby, refreshCloudNearby, refreshKnownPrinters } from './discovery'
import { CLOUD_NEARBY_REFRESH_MS, presenceState } from './local-presence'

/** How often the clock the list's age is judged by moves while the tab is shown, ms: the longest a lapsed list shows. */
export const PRESENCE_CLOCK_MS = 10_000

/** The least time between two reads caused by `navigator.connection` changes, ms. */
export const LINK_READ_GAP_MS = 5_000

interface Connection extends EventTarget {
  type?: string;
}

function connection (): Connection | undefined {
  return typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { connection?: Connection }).connection
}

let watchers = 0
let stopAll: (() => void) | null = null

function begin (): () => void {
  const shown = () => document.visibilityState !== 'hidden'
  const tick = () => { presenceState.now = Date.now() }
  // The service's list, and the printers this page found itself: a record that stops answering leaves `found`.
  const readAgain = () => {
    tick()
    refreshCloudNearby().catch(() => {})
    refreshKnownPrinters().catch(() => {})
  }
  // The network under the page changed: nothing remembered about the old one is evidence about this one.
  const changed = () => {
    tick()
    invalidateCloudNearby()
    forgetSecureReach()
    if (navigator.onLine) readAgain()
  }
  // `change` also fires when only the link's speed moves, so it reads again and forgets nothing: a read that
  // comes back without a printer ends its presence, one that has it keeps it.
  // A hidden tab catches up when it is shown, and a burst of changes is one read.
  let lastLinkRead = 0
  const linkChanged = () => {
    const now = Date.now()
    if (!navigator.onLine || !shown() || now - lastLinkRead < LINK_READ_GAP_MS) return
    lastLinkRead = now
    readAgain()
  }
  const onVisible = () => {
    if (shown()) readAgain()
  }

  tick()
  window.addEventListener('online', changed)
  window.addEventListener('offline', changed)
  document.addEventListener('visibilitychange', onVisible)
  const link = connection()
  link?.addEventListener('change', linkChanged)
  // A tab nobody is looking at neither reads nor ticks: `onVisible` catches up when it is shown.
  const clock = window.setInterval(() => { if (shown()) tick() }, PRESENCE_CLOCK_MS)
  const refresh = window.setInterval(() => { if (shown()) readAgain() }, CLOUD_NEARBY_REFRESH_MS)

  return () => {
    window.removeEventListener('online', changed)
    window.removeEventListener('offline', changed)
    document.removeEventListener('visibilitychange', onVisible)
    link?.removeEventListener('change', linkChanged)
    window.clearInterval(clock)
    window.clearInterval(refresh)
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

/**
 * KAN-9641: the one guarded recovery from a stale hashed asset. The logic lives in vite.config.startup.ts
 * (assetRecoverySource), inlined in the built page's bootstrap, so it can run even when the entry script itself
 * is what 404s; the build exposes it as window.muonAssetRecovery. Dev builds have no bootstrap, so nothing happens.
 * Its 60 s stamp in sessionStorage expires by itself; nothing clears it sooner, so a broken deploy cannot loop.
 *
 * KAN-13866: it loads the page afresh only once no emergency stop is being sent and its answer is off the page. Files fail
 * on the same weak connection on which a stop needs its later tries, and both the tries and the answer live in the page.
 */
import { leavePageAfterStops, missedWhileWaiting } from '@/services/control/leave-page'
import { isDecoration } from './decoration'

interface AssetRecoveryWindow {
  /** `leave` gets the reload itself, last of all, and runs it when the page may go. */
  muonAssetRecovery?: (leave?: typeof leavePageAfterStops) => false | Promise<boolean>
}

const host = (): AssetRecoveryWindow => (typeof window === 'undefined' ? {} : window as unknown as AssetRecoveryWindow)

/** True when a refresh-and-reload is under way or waits for a stop (the caller then leaves the failure alone); false when it declined. */
export function recoverStaleAsset (): boolean {
  if (import.meta.env.DEV) return false
  try {
    return !!host().muonAssetRecovery?.(leavePageAfterStops)
  } catch {
    return false
  }
}

/**
 * One stale-chunk failure, possibly reported by several handlers at once. The guarded recovery is the only reload
 * path whenever the bootstrap exists; `fallback` (the older per-build reload) runs only where it does not.
 * True when the failure is handled (a reload is under way, or the fallback reloaded).
 */
export function handleStaleChunk (fallback: () => boolean): boolean {
  missedWhileWaiting()
  if (import.meta.env.DEV) return fallback()
  if (recoverStaleAsset()) return true
  if (typeof host().muonAssetRecovery === 'function') return false
  return fallback()
}

/** Vite's own report of a page file that could not be fetched. */
export function onPreloadError (event: Event & { payload?: unknown }, fallback: () => boolean): void {
  if (isDecoration(event.payload)) return
  // KAN-9641: the guarded refresh-and-reload (60 s, never in dev) is the only reload path in a build; the per-build reload is the fallback only where there is no bootstrap.
  if (handleStaleChunk(fallback)) event.preventDefault()
}

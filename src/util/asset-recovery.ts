/**
 * KAN-9641: the one guarded recovery from a stale hashed asset. The logic lives in vite.config.startup.ts
 * (assetRecoverySource), inlined in the built page's bootstrap, so it can run even when the entry script itself
 * is what 404s; the build exposes it as window.muonAssetRecovery. Dev builds have no bootstrap, so nothing happens.
 * Its 60 s stamp in sessionStorage expires by itself; nothing clears it sooner, so a broken deploy cannot loop.
 */

interface AssetRecoveryWindow {
  muonAssetRecovery?: () => false | Promise<boolean>
}

const host = (): AssetRecoveryWindow => (typeof window === 'undefined' ? {} : window as unknown as AssetRecoveryWindow)

/** True when a refresh-and-reload is under way (the caller then leaves the failure alone); false when it declined. */
export function recoverStaleAsset (): boolean {
  if (import.meta.env.DEV) return false
  try {
    return !!host().muonAssetRecovery?.()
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
  if (import.meta.env.DEV) return fallback()
  if (recoverStaleAsset()) return true
  if (typeof host().muonAssetRecovery === 'function') return false
  return fallback()
}

/**
 * KAN-9641: the one guarded recovery from a stale hashed asset. The logic lives in vite.config.startup.ts
 * (assetRecoverySource), inlined in the built page's bootstrap, so it can run even when the entry script itself
 * is what 404s; the build exposes it as window.muonAssetRecovery. Dev builds have no bootstrap, so nothing happens.
 */

interface AssetRecoveryWindow {
  muonAssetRecovery?: () => false | Promise<boolean>
  muonClearAssetGuard?: () => void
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

/** The page is up: the next deploy may recover again. */
export function clearAssetReloadGuard (): void {
  try { host().muonClearAssetGuard?.() } catch { /* nothing to clear */ }
}

/** Waits a while after mount before clearing, so a chunk that fails right after mounting cannot loop. */
export function clearAssetReloadGuardAfterStable (delayMs = 30_000): void {
  setTimeout(clearAssetReloadGuard, delayMs)
}

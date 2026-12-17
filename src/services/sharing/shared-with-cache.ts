/**
 * The cache behind "Shared with N", kept apart from the reads so that `muon-cloud/state.ts` can clear it when the
 * session is dropped without importing the sharing adapter (which imports the account client, which imports the
 * cloud state). This file imports nothing of Control's.
 */
import Vue from 'vue'

/** Bumped whenever the cache is cleared, so a drawn row reads again (after a share changes, or the account leaves). */
export const sharedWithChanges = Vue.observable({ rev: 0 })

const SEPARATOR = '\n'
const cache = new Map<string, { at: number, value: Promise<unknown> }>()
/** Bumped by a full clear: a read that was in flight then belongs to an account that has left, and is dropped. */
let generation = 0

export const cacheKey = (accountId: string, printerId: string): string => `${accountId}${SEPARATOR}${printerId}`

export const currentGeneration = (): number => generation

export function cachedRead<T> (key: string, now: number, ttlMs: number): Promise<T> | undefined {
  const hit = cache.get(key)
  return hit && now - hit.at < ttlMs ? hit.value as Promise<T> : undefined
}

export function rememberRead (key: string, at: number, value: Promise<unknown>): void {
  cache.set(key, { at, value })
}

/** One printer's people changed (an invite, a removal): read them again. With no printer, forget everything (sign-out). */
export function forgetSharedWith (printerId?: string): void {
  if (printerId === undefined) {
    generation++
    cache.clear()
  } else {
    for (const key of [...cache.keys()]) {
      if (key.endsWith(`${SEPARATOR}${printerId}`)) cache.delete(key)
    }
  }
  sharedWithChanges.rev++
}

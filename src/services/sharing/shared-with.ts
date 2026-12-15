/**
 * "Shared with N" on the owner's printer card (storyboard v3 frames 2.16, 2.18, 2.20): who a printer is shared with,
 * read through the sharing adapter. Each printer is read once per minute per account however often its card is drawn.
 * A console with no such route (404/405/501), or one that does not answer, is asked again after the same minute; the
 * row stays hidden meanwhile. Nothing outlives the account: `forgetSharedWith()` (shared-with-cache.ts) runs when the session is dropped.
 */
import { loadShares } from './api'
import { cacheKey, cachedRead, currentGeneration, rememberRead } from './shared-with-cache'
import { publicAvatarUrl } from '@/services/account/avatar'
import type { PrinterShare } from '@/services/account/api'

export interface SharedPerson {
  id: string;
  initial: string;
  photo: string | null;
  label: string;
}

export interface SharedWith {
  count: number;
  /** The first people, as many as the row draws. */
  people: SharedPerson[];
  /** The people beyond those drawn. */
  more: number;
}

/** How many avatars the row draws before "+k". */
export const MAX_AVATARS = 4
const TTL_MS = 60_000

/** A share the person has not accepted yet is an invite, not a person with access. */
export function summariseShares (shares: PrinterShare[]): SharedWith {
  const accepted = shares.filter(share => share.accepted !== false)
  const people = accepted.slice(0, MAX_AVATARS).map((share): SharedPerson => {
    const label = share.name?.trim() || share.email
    return {
      id: share.id,
      initial: label.charAt(0).toUpperCase(),
      photo: share.avatar_url ? publicAvatarUrl(share.avatar_url) : null,
      label
    }
  })
  return { count: accepted.length, people, more: accepted.length - people.length }
}

/** The people a printer is shared with, or null when the console cannot say (unsupported, or it did not answer). */
export function sharedWith (accountId: string, printerId: string, now = Date.now()): Promise<SharedWith | null> {
  const key = cacheKey(accountId, printerId)
  const hit = cachedRead<SharedWith | null>(key, now, TTL_MS)
  if (hit) return hit
  const started = currentGeneration()
  const value = loadShares(printerId).then(result => (result.ok && started === currentGeneration() ? summariseShares(result.value) : null))
  rememberRead(key, now, value)
  return value
}

/**
 * "Shared with N" on the owner's printer card (storyboard v3 frames 2.16, 2.18, 2.20): who a printer is shared with,
 * read through the sharing adapter. Each printer is read once per minute however often its card is drawn; a console
 * that has no such route (404/405/501) is asked once and the row stays hidden.
 */
import { loadShares } from './api'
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

const cache = new Map<string, { at: number, value: Promise<SharedWith | null> }>()

/** The people a printer is shared with, or null when the console cannot say (unsupported, or it did not answer). */
export function sharedWith (printerId: string, now = Date.now()): Promise<SharedWith | null> {
  const hit = cache.get(printerId)
  if (hit && now - hit.at < TTL_MS) return hit.value
  const value = loadShares(printerId).then(result => (result.ok ? summariseShares(result.value) : null))
  cache.set(printerId, { at: now, value })
  return value
}

export function forgetSharedWith (): void {
  cache.clear()
}

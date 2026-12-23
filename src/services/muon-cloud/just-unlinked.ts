/**
 * Printers this browser unlinked a moment ago. The service's lists, a LAN probe or an advert can still say "linked" for a
 * while; every place that repeats such a word asks here (KAN-12443). A leaf: discovery and state both read it, so it imports
 * nothing of this app's (a type import counts too: the circular check follows it).
 */
import Vue from 'vue'

export const justUnlinked = Vue.observable<{ at: Record<string, number> }>({ at: {} })
const JUST_UNLINKED_MS = 60_000

/** Unlinked here a moment ago, and the account has not listed it since (reconciled by the next list). */
export function wasJustUnlinked (id: string | null | undefined, now = Date.now()): boolean {
  const at = id ? justUnlinked.at[id.toLowerCase()] : undefined
  return at !== undefined && now - at < JUST_UNLINKED_MS
}

/** What a list or probe says about "linked", unless it is what this browser has just undone. */
export function stillLinked (id: string | null | undefined, saidLinked: boolean): boolean {
  return saidLinked && !wasJustUnlinked(id)
}

/**
 * Whether to say a printer is another account's: its row or a probe says so, and it is not what this browser has just
 * undone. A probe that names no email names no other account: a printer does not give it out on the network.
 */
export function namesAnotherAccount (entry: {
  linkedTo: string | null;
  cloud?: object;
  endpointId: string | null;
  lan?: { endpointId?: string | null, link?: { account?: string | null } | null };
}): boolean {
  if (entry.linkedTo !== 'other') return false
  return !!entry.cloud || !!entry.lan?.link?.account || !wasJustUnlinked(entry.endpointId ?? entry.lan?.endpointId)
}

/**
 * What counts as "on this network" (KAN-12454, KAN-12455).
 *
 * A printer is on this network only on live evidence: this page's own LAN probe answered (`entry.lan`), a local
 * session is open (`active === 'local'`), a secure name this browser reached lately (`knownReachable`), or a
 * reply to a listed address. The list itself is just a hint and goes stale (it is read, not asked of the
 * printer), so it lapses after {@link CLOUD_NEARBY_TTL_MS} and is read again every {@link CLOUD_NEARBY_REFRESH_MS}
 * (`presence-watch.ts`), and emptied when the network changes.
 */
import Vue from 'vue'
import { listingAnswered } from './listing'
import type { CloudNearbyPrinter } from './discovery'
import { knownReachable, secureNameOf } from '@/services/secure-origin/hosted'

/** How often the service's same-network list is read again while someone is looking at the page, ms. */
export const CLOUD_NEARBY_REFRESH_MS = 30_000

/** How long one reading of that list counts, ms: three refreshes, so one late refresh does not drop it. */
export const CLOUD_NEARBY_TTL_MS = 3 * CLOUD_NEARBY_REFRESH_MS

/**
 * The clock the same-network list is judged by, reactive so a card changes when the list lapses, not at the next
 * refresh. Moved by `watchPresence` while a page that shows printers is open. Whether the browser has a network at
 * all is `networkState.online` (connection/network.ts).
 */
export const presenceState = Vue.observable({
  /** The time the same-network list is judged against: it moves, so the list can lapse on screen. */
  now: Date.now()
})

/**
 * The time to judge the list by: the clock below, which is what makes a computed value look again, but never earlier
 * than the real time, so a clock nobody is moving (no page watching) cannot hold a list fresh for ever.
 */
export function presenceClock (): number {
  return Math.max(presenceState.now, Date.now())
}

interface NearbyAge<T> {
  cloudNearby: T[];
  /** When `cloudNearby` was last read from the service, ms. Omitted or 0: nothing says how old it is, and it is used as given. */
  cloudNearbyAt?: number;
  /** The clock to judge its age by; `now`, else the real time, when omitted. */
  presenceNow?: number;
  now?: number;
}

/** The service's same-network list while it is recent, else none: an old list says where a printer was. */
export function freshNearby<T> (src: NearbyAge<T>): T[] {
  if (!src.cloudNearbyAt) return src.cloudNearby
  const now = src.presenceNow ?? src.now ?? Date.now()
  return now - src.cloudNearbyAt < CLOUD_NEARBY_TTL_MS ? src.cloudNearby : []
}

interface PresenceEntry {
  lan?: unknown;
  active: 'local' | 'cloud' | null;
  route?: string;
  cloud?: { secure_name?: unknown };
  beside?: Partial<CloudNearbyPrinter>;
}

/**
 * Whether a printer answers on this network now, with no help from the internet: its LAN probe, an open local
 * session, or a secure name this browser reached lately. Never the service's list, which the internet supplies.
 */
export function hasLiveLocalEvidence (entry: PresenceEntry, now = Date.now()): boolean {
  if (entry.lan || entry.active === 'local' || (entry.beside && listingAnswered(entry.beside, now))) return true
  const name = secureNameOf(entry.cloud) ?? secureNameOf({ secure_name: entry.beside?.secureName })
  return !!name && knownReachable(name, now)
}

/**
 * Whether a printer of the account is offline for this browser: it has no network (`online` false), and nothing local
 * or over Bluetooth answers for the printer. The service cannot be reached, so what it last said is no evidence.
 * The one rule behind the card's Offline and the page's offline count, so the two agree (KAN-12454).
 */
export function offlineForBrowser (entry: PresenceEntry, online: boolean, now = Date.now()): boolean {
  return !online && !!entry.cloud && entry.route !== 'bluetooth' && !hasLiveLocalEvidence(entry, now)
}

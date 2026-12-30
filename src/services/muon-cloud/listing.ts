import i18n from '@/plugins/i18n'
import type { DirectoryEntry } from './directory-entry'
import type { CloudNearbyPrinter } from './discovery'
import { isPrivateAddress } from './private-address'
import { triesOf } from './secure-tries'

export type LocalAccess = PermissionState | 'unknown' | null

export function listingText (key: 'moved' | 'restartIdle' | 'internet' | 'unchecked' | 'checking' | 'silent' | 'blocked' | 'permission' | 'unsupported' | 'unsaved' | 'hotspot' | 'help' | 'title', name = ''): string {
  return i18n.t(`app.listing.${key}`, { name }).toString()
}

/** A shared internet connection suggests routes. Only this browser's replies establish local presence. */
export function listingAnswered (row: Partial<CloudNearbyPrinter>, now = Date.now()): boolean {
  if (!row.printerId) return false
  const { here, lan, name, hereAt, lanAt, completed } = triesOf(row.printerId)
  const recent = (at?: number) => at !== undefined && now >= at && now - at < 5 * 60_000
  return (row.identityCheck === 'answered' && recent(row.identityAt)) ||
    (here === 'yes' && recent(hereAt)) || (lan === 'up' && recent(lanAt)) || (name === 'reached' && recent(completed))
}

export function listingLimit (id: string, access?: LocalAccess): string | null {
  if (access === 'denied' || triesOf(id).name === 'blocked') return listingText('blocked')
  if (access === 'prompt') return listingText('permission')
  if (access === 'unknown') return listingText('unsupported')
  return null
}

export function listingFailed (row: CloudNearbyPrinter): boolean {
  const { here, lan, name } = triesOf(row.printerId)
  return row.identityCheck === 'silent' || here === 'no' || lan === 'failed' || name === 'unreachable' || name === 'late'
}

/** Whether the last status read of a saved printer of this entry failed (https page, `discoveryState.unread`). */
export function readFailed (e: Pick<DirectoryEntry, 'endpointId' | 'saved'>, unread?: Record<string, number>): boolean {
  if (!unread) return false
  // A printer with only a plain address is marked by its id: two can be saved at one address (KAN-12442).
  if (e.endpointId && e.endpointId.toLowerCase() in unread) return true
  return (e.saved ?? []).some(s => {
    try { return new URL(s.apiUrl).host in unread } catch { return false }
  })
}

/** `unread`: this page asked the printer at its saved address and got no answer. That is a real try, too (KAN-14760). */
export function listingLabel (row: CloudNearbyPrinter, access?: LocalAccess, unread = false): string {
  const { here, lan, name } = triesOf(row.printerId)
  if (access === 'denied' || name === 'blocked') return listingText('blocked')
  if (row.identityCheck === 'checking' || name === 'asking' || lan === 'asking' || here === 'asking') return listingText('checking')
  return listingLimit(row.printerId, access) ?? listingText(unread || listingFailed(row) ? 'silent' : 'unchecked')
}

/** These ranges are also ordinary LANs. Neither silence nor another printer answering proves a different network. */
export function hotspotPossible (addresses: string[]): boolean {
  return addresses.some(a => isPrivateAddress(a) && /^(?:192\.168\.(?:137|43|2)|172\.20\.10)\./.test(a))
}
